/**
 * The Ultramag: a long-slide hand cannon after the FK BRNO Field Pistol, built big. A deep rounded slide in gunmetal nitride
 * over a black dust-cover frame that runs flush to the muzzle, a deep flute down each side of the dust cover with the
 * counterweight rod riding in it over a red inset line, slanted serrations fore and aft, a CZ-style frame with a hooked
 * hammer, a round trigger guard with a forward spur, and a long raked grip in chunky red anodized panels.
 *
 * Every shot runs the slide far back and lets it hang there: the case leaves through the port, the next round climbs out of
 * the magazine, and the slide strips it forward into the chamber you can see through the port. Origin at the top of the grip.
 *
 * Its mods (weapons/mods.ts), each a part shown while fitted, all four stacking: a square suppressor on a barrel stub, its top
 * under the sight line; a chunky reflex sight on the slide ahead of the rear sight, close to the eye for a wide window; a laser module
 * under the dust cover; and an extended magazine standing out of the grip. A compensator takes the can's place on the barrel.
 * Authored a tenth larger than it is built: the whole mesh is scaled by `S` before it becomes a model, so every number below is in the authored size and `k()` scales the rest.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher, type PartNode, type V3 } from '../kit/mesher';
import { circle, curve, poly, rect, slot, slotRow, type P2, type V2 } from '../kit/shapes';
import { screwX } from '../kit/details';
import { hold, inOut, inQuad, outCubic, outQuad, seg, thud } from '../curves';
import type { Anim, ViewDef } from '../def';
import { HANDS } from '../poses';
import { pullTrigger, round } from './common';
import { OPTIC_GLOWS, openReflex } from './optics';
import { TORCH, weaponLight } from './light';
import { animateRiotShield, attachRiotShieldHand, buildRiotShield } from './shield';
import { COMP, ULTRAMAG_SLIDE } from '../../mods';

/** Built size against authored: the owner found it too big for the hands at full size. */
const S = 0.9;
/** An authored point at the built size. */
const k = (v: V3): V3 => [v[0] * S, v[1] * S, v[2] * S];
const BORE = 0.0475;
const MUZZLE = -0.335;
/** Hyper Mag Rebarrel: extended cyberpunk Desert Eagle monolith muzzle & front sight post. */
const HYPER_MUZZLE = -0.43;
const HYPER_POST_Z = HYPER_MUZZLE + 0.022;
const HYPER_SW = 0.026;
const HYPER_SLIDE_FRONT = -0.082;
const HYPER_SLIDE_REAR = 0.122;
/** Slide underside and top, and its half width. */
const SY0 = 0.024;
const SY1 = 0.066;
const SW = 0.0195;
/** Where the breech face rests (the back of the chamber), and the front of the ejection port. */
const BREECH = 0.012;
const PORT = -0.064;
const SLIDE_REAR = 0.106;
/** Length of the low step behind the breech face. */
const SCOOP = 0.026;
/** The sight line: the three dots sit on it. The rear blade's middle and the front post along the slide. */
const SIGHT_Y = 0.0725;
const REAR_Z = 0.089;
const POST_Z = MUZZLE + 0.018;
/** Exaggerated travel: long enough that a whole round fits between the breech face and the chamber. */
const TRAVEL = 0.074;
/** Half width of the frame at the dust cover, and of its core inside the flutes. */
const FW = 0.0206;
const CORE = 0.016;
const ROUND_R = 0.0072;
const CASE = 0.031;
const BULLET = 0.016;
/** The top round in the magazine: head just ahead of the breech face at full travel. */
const FEED_Y = 0.017;
const FEED_Z = BREECH + TRAVEL - 0.002;
const MAG_Y = 0.014;
const MAG_Z = 0.056;
/** The oversized offset-monolith suppressor: from the muzzle face forward, half width, height above bore (under SIGHT_Y) and deep belly below bore. */
const CAN_LEN = 0.35;
const CAN_W = 0.0265;
const CAN_TOP = 0.0186;
const CAN_BOT = 0.062;
/** The compensator's length from the muzzle face forward. Its section is the slide's over the frame's. */
const COMP_LEN = 0.08;
/** The low-profile open reflex sight on the slide optic cut, just ahead of the rear sight. */
const RMR_Z = 0.0585;

const NITRIDE: Finish = { color: 0x737b85, rough: 0.32, metal: 0.9, wear: 0.18, kind: Kind.brushed };
const FRAME: Finish = { color: 0x1e2024, rough: 0.5, metal: 0.55, wear: 0.3 };
const STAINLESS: Finish = { color: 0xc3c8cd, rough: 0.22, metal: 1, wear: 0.05, kind: Kind.brushed };
const RED: Finish = { color: 0xa8231c, rough: 0.4, metal: 0.55, wear: 0.55 };
const RED_TEXTURE: Finish = { ...RED, rough: 0.62, kind: Kind.stipple };
/** The compensator's nitride: the slide's, a shade darker, so it reads as a part of its own. */
const COMP_NITRIDE: Finish = { ...NITRIDE, color: 0x5d646d };
/** Suppressor outer shroud (matte dark carbon/anodized weave) and machined dark-titanium collar, clamps and muzzle hardware. */
const CAN_SHROUD: Finish = { color: 0x23262c, rough: 0.42, metal: 0.38, wear: 0.35, kind: Kind.carbon };
const CAN_TITANIUM: Finish = { color: 0x4c535e, rough: 0.29, metal: 0.92, wear: 0.22, kind: Kind.brushed };
/** Competition race-gun finishes: TiN gold-titanium fluted match barrel and dark-anodized competition slide. */
const RACE_SLIDE: Finish = { color: 0x4b515c, rough: 0.26, metal: 0.92, wear: 0.14, kind: Kind.brushed };
const RACE_GOLD: Finish = { color: 0xc9a34c, rough: 0.2, metal: 0.96, wear: 0.08, kind: Kind.brushed };
/** Hyper Mag Rebarrel brutalist cyberpunk armor finishes. */
const HYPER_ARMOR: Finish = { color: 0x1c1f25, rough: 0.38, metal: 0.78, wear: 0.28, kind: Kind.brushed };
const HYPER_STEEL: Finish = { color: 0x454d58, rough: 0.27, metal: 0.94, wear: 0.2, kind: Kind.brushed };
const HYPER_COPPER: Finish = { color: 0x9c5a2c, rough: 0.28, metal: 0.92, wear: 0.18 };

/** Slide section, seen from behind: flat sides, a steep facet, then a rounded top flat. */
function slideSection(): V2[] {
  return poly([
    [-SW + 0.0016, SY0], [SW - 0.0016, SY0], [SW, SY0 + 0.005], [SW, 0.053], [SW - 0.0042, 0.0635, 0.003],
    [SW - 0.0085, SY1, 0.004], [-SW + 0.0085, SY1, 0.004], [-SW + 0.0042, 0.0635, 0.003], [-SW, 0.053], [-SW, SY0 + 0.005],
  ], 0.0016);
}

/** Wide angular cyberpunk Desert Eagle cross-section: flared armored flanks beveling cleanly into the sight deck at SY1. */
function hyperSection(w = HYPER_SW, top = SY1): V2[] {
  return poly([
    [-SW + 0.001, SY0], [SW - 0.001, SY0],
    [w, 0.032], [w, 0.051],
    [w - 0.0075, top - 0.003, 0.002], [0.012, top, 0.002],
    [-0.012, top, 0.002], [-w + 0.0075, top - 0.003, 0.002],
    [-w, 0.051], [-w, 0.032],
  ], 0.0012);
}

/** Slanted serrations on both flanks of the slide, from z0 to z1: raised ribs over a dark cut. */
function serrations(m: Mesher, z0: number, z1: number, count: number, finish: Finish = NITRIDE): void {
  const y = 0.0435;
  m.mirror(() => {
    m.use(F.black);
    m.at([SW + 0.0001, y, (z0 + z1) / 2], null, () => m.box(0.0006, 0.015, z1 - z0, 0.0002));
    m.use(finish);
    for (let index = 0; index < count; index++) {
      const z = z0 + 0.003 + (index / (count - 1)) * (z1 - z0 - 0.006);
      m.at([SW + 0.0004, y, z], [0.34, 0, 0], () => m.box(0.0014, 0.0155, 0.0026, 0.0005));
    }
  });
}

/** Shared rear slide iron U-notch blade and tritium dots, positioned at `rearZ`. */
function rearSight(m: Mesher, rearZ: number, finish: Finish = FRAME): void {
  m.use(finish);
  m.at([0, 0, rearZ], null, () => m.front(poly([
    [-0.0105, SY1 - 0.001, 0], [0.0105, SY1 - 0.001, 0], [0.0088, SIGHT_Y + 0.0052, 0.0012], [0.0021, SIGHT_Y + 0.0052, 0.0004],
    [0.0021, SIGHT_Y - 0.0017, 0.0012], [-0.0021, SIGHT_Y - 0.0017, 0.0012], [-0.0021, SIGHT_Y + 0.0052, 0.0004], [-0.0088, SIGHT_Y + 0.0052, 0.0012],
  ], 0.0008), 0.016, { bevel: 0.0009 }));
  m.glow('rear', () => m.mirror(() => m.at([0.0054, SIGHT_Y, rearZ + 0.0083], null, () => m.cyl(0.0009, 0.0006, 8, 0))));
}

/** Shared breech face + extractor detail inside the ejection port. */
function breechDetail(m: Mesher, sw = SW): void {
  m.use(F.steelDark);
  m.at([0, BORE, BREECH], null, () => m.cyl(0.0078, 0.0014, 14, 0.0003));
  m.use(STAINLESS);
  m.at([sw - 0.0035, BORE + 0.004, BREECH - 0.003], null, () => m.box(0.003, 0.006, 0.012, 0.0005));
}

function slide(m: Mesher): NonNullable<ViewDef['mods']>['ultramagDot'] {
  let dotLook!: NonNullable<ViewDef['mods']>['ultramagDot'];
  const section = slideSection();
  const scoop = poly([
    [-SW + 0.0016, SY0], [SW - 0.0016, SY0], [SW, SY0 + 0.005], [SW, 0.0545], [SW - 0.0016, 0.056], [-SW + 0.0016, 0.056], [-SW, 0.0545], [-SW, SY0 + 0.005],
  ], 0.0012);
  const leftRail = poly([[-SW + 0.0016, SY0], [-SW + 0.0062, SY0], [-SW + 0.0062, 0.0525], [-SW + 0.0012, 0.053], [-SW, 0.051], [-SW, SY0 + 0.005]], 0.001);
  const rightRail = poly([[SW - 0.0056, SY0], [SW - 0.0016, SY0], [SW, SY0 + 0.005], [SW, 0.036], [SW - 0.0056, 0.036]], 0.0012);

  m.part('slide', [0, BORE, 0], () => m.at([0, -BORE, 0], null, () => {
    // Stock Ultramag slide (hidden when Lightened Slide or Hyper Mag Rebarrel is fitted).
    m.part('slideStd', [0, 0, 0], () => {
      m.use(NITRIDE);
      // Forward of the port: the bore shows through the face, the barrel crown a step inside it.
      m.at([0, 0, (MUZZLE + PORT) / 2], null, () => m.front(section, PORT - MUZZLE, { bevel: 0.0022, holes: [circle(0, BORE, 0.0122, 20)] }));
      // Behind the breech face the top is scooped down to the bore line for a few centimetres, so the round ahead of the face
      // is not hidden behind the full-height block from the eye.
      m.at([0, 0, BREECH + SCOOP / 2], null, () => m.front(scoop, SCOOP + 0.002, { bevel: 0.0016, capBack: false }));
      m.at([0, 0, (BREECH + SCOOP + SLIDE_REAR) / 2], null, () => m.front(section, SLIDE_REAR - BREECH - SCOOP, { bevel: 0.0022 }));
      // The port is open across the whole top, where the eye is in first person, and the right flank is cut down to a rail.
      m.at([0, 0, (PORT + BREECH) / 2], null, () => {
        m.front(leftRail, BREECH - PORT + 0.002, { capFront: false, capBack: false });
        m.front(rightRail, BREECH - PORT + 0.002, { capFront: false, capBack: false });
      });
      serrations(m, -0.268, -0.212, 11);
      serrations(m, 0.052, 0.1, 10);
      // Rear face: anti-glare grooves across it and a small firing-pin cap, nothing to catch the eye under the sights.
      m.use(F.black);
      for (let index = 0; index < 6; index++) {
        m.at([0, 0.03 + index * 0.0045, SLIDE_REAR + 0.0002], null, () => m.box(SW * 2 - 0.006, 0.0012, 0.0006, 0.0002));
      }
      m.use(STAINLESS);
      m.at([0, BORE, SLIDE_REAR + 0.0012], null, () => m.cyl(0.0021, 0.0016, 10, 0.0004));
      breechDetail(m);
      rearSight(m, REAR_Z);
      m.use(FRAME);
      m.at([0, 0, POST_Z], null, () => m.side(poly([
        [0.0045, SY1 - 0.001, 0], [0.0035, SIGHT_Y + 0.004, 0.0007], [-0.003, SIGHT_Y + 0.004, 0.001], [-0.008, SY1 - 0.001, 0],
      ], 0.0008), 0.0055, { bevel: 0.0006 }));
      m.glow('sight', () => m.at([0, SIGHT_Y, POST_Z + 0.0042], null, () => m.cyl(0.0016, 0.0008, 10, 0)));
      // A red inset line low on each flank of the rear slide: the one piece of light on the slide.
      m.use(F.black);
      m.mirror(() => m.at([SW + 0.0001, 0.032, 0.062], null, () => m.box(0.0006, 0.0034, 0.062, 0.0002)));
      m.glow('accent', () => m.mirror(() => m.at([SW + 0.0004, 0.032, 0.062], null, () => m.box(0.0004, 0.0012, 0.058, 0))));
    });

    // Competition Lightened Slide (`ultramagSlide`): milled angled side & top lightning cuts exposing the TiN fluted match barrel.
    m.part('slideLight', [0, 0, 0], () => {
      const zFrontEnd = MUZZLE + 0.03;
      const zRearBridge = PORT - 0.022;
      const spanLen = zRearBridge - zFrontEnd;
      const spanMid = (zFrontEnd + zRearBridge) / 2;

      m.use(RACE_SLIDE);
      // Solid muzzle nose & port bridge bulkheads framing the cut-through hollow forward section.
      m.at([0, 0, (MUZZLE + zFrontEnd) / 2], null, () => m.front(section, zFrontEnd - MUZZLE, { bevel: 0.0018, holes: [circle(0, BORE, 0.0124, 16)] }));
      m.at([0, 0, (zRearBridge + PORT) / 2], null, () => m.front(section, PORT - zRearBridge, { bevel: 0.0016, holes: [circle(0, BORE, 0.0122, 16)] }));
      // Lower slide guide rails running beneath the side lightning windows.
      m.mirror(() => {
        const lowerRail = poly([[SW - 0.0048, SY0], [SW - 0.0016, SY0], [SW, SY0 + 0.005], [SW, 0.035], [SW - 0.0048, 0.035]], 0.001);
        m.at([0, 0, spanMid], null, () => m.front(lowerRail, spanLen + 0.003, { bevel: 0.0008, capFront: false, capBack: false }));
        // Sculpted upper bevel rails framing the open top lightning windows so the gleaming fluted gold barrel shows from ADS/hip.
        const upperBevel = poly([
          [SW - 0.0046, 0.0545], [SW, 0.0545], [SW - 0.0042, 0.0635, 0.002], [SW - 0.0085, SY1, 0.002],
          [0.0102, SY1, 0.001], [0.0102, 0.0605], [SW - 0.0046, 0.0565],
        ], 0.0009);
        m.at([0, 0, spanMid], null, () => m.front(upperBevel, spanLen + 0.003, { bevel: 0.0008, capFront: false, capBack: false }));
        // Side flank plates with 4 real cut-through angled competition lightning windows revealing the fluted barrel & guide rod.
        const sideWall = poly([
          [zFrontEnd - 0.001, 0.0345], [zRearBridge + 0.001, 0.0345],
          [zRearBridge + 0.001, 0.056], [zFrontEnd - 0.001, 0.056],
        ], 0.0008);
        const sideCuts = slotRow(zFrontEnd + 0.025, 0.0455, zRearBridge - 0.025, 0.0455, 4, 0.026, 0.0112, 0.56);
        m.at([SW - 0.0022, 0, 0], null, () => m.side(sideWall, 0.0044, { bevel: 0.0007, holes: sideCuts }));
      });
      // Four narrow competition top cross-bridges creating 3 crisp open top lightning windows over the fluted barrel.
      for (const bz of [-0.282, -0.224, -0.166, -0.108]) {
        m.at([0, 0.0632, bz], null, () => m.box(0.0218, 0.0052, 0.0115, 0.0009));
      }
      // Anodized competition red bevel accent bars along the lower window ledges.
      m.use(RED);
      m.mirror(() => m.at([SW - 0.0004, 0.0332, spanMid], null, () => m.box(0.0012, 0.0022, spanLen - 0.014, 0.0004)));

      // Rear half (breech scoop, RMR deck, port rails, sharp competition serrations).
      m.use(RACE_SLIDE);
      m.at([0, 0, BREECH + SCOOP / 2], null, () => m.front(scoop, SCOOP + 0.002, { bevel: 0.0014, capBack: false }));
      m.at([0, 0, (BREECH + SCOOP + SLIDE_REAR) / 2], null, () => m.front(section, SLIDE_REAR - BREECH - SCOOP, { bevel: 0.0018 }));
      m.at([0, 0, (PORT + BREECH) / 2], null, () => {
        m.front(leftRail, BREECH - PORT + 0.002, { capFront: false, capBack: false });
        m.front(rightRail, BREECH - PORT + 0.002, { capFront: false, capBack: false });
      });
      serrations(m, 0.052, 0.1, 9, RACE_SLIDE);
      // Forward muzzle competition grab ribs ahead of the lightning cuts.
      serrations(m, MUZZLE + 0.005, zFrontEnd - 0.003, 4, RACE_SLIDE);
      m.use(STAINLESS);
      m.at([0, BORE, SLIDE_REAR + 0.0012], null, () => m.cyl(0.0021, 0.0016, 10, 0.0004));
      breechDetail(m);
      rearSight(m, REAR_Z);
      // High-visibility competition fiber-optic front post.
      m.use(FRAME);
      m.at([0, 0, POST_Z], null, () => m.side(poly([
        [0.0045, SY1 - 0.001, 0], [0.0035, SIGHT_Y + 0.004, 0.0007], [-0.003, SIGHT_Y + 0.004, 0.001], [-0.008, SY1 - 0.001, 0],
      ], 0.0008), 0.005, { bevel: 0.0005 }));
      m.glow('sight', () => m.at([0, SIGHT_Y, POST_Z + 0.001], null, () => m.cyl(0.0016, 0.0075, 10, 0)));
      m.glow('accent', () => m.mirror(() => m.at([SW + 0.0004, 0.032, 0.062], null, () => m.box(0.0004, 0.0014, 0.058, 0))));
    });

    // Hyper Mag Rebarrel (`ultramagHyper`): massive rear-reciprocating armored Desert Eagle cyber-slide locking behind the fixed shroud.
    m.part('slideHyper', [0, 0, 0], () => {
      const hSec = hyperSection(HYPER_SW, SY1);
      const hScoop = poly([
        [-SW + 0.001, SY0], [SW - 0.001, SY0], [HYPER_SW, 0.032], [HYPER_SW, 0.052],
        [HYPER_SW - 0.005, 0.056], [-HYPER_SW + 0.005, 0.056], [-HYPER_SW, 0.052], [-HYPER_SW, 0.032],
      ], 0.001);
      m.use(HYPER_ARMOR);
      m.at([0, 0, BREECH + SCOOP / 2], null, () => m.front(hScoop, SCOOP + 0.002, { bevel: 0.0014, capBack: false }));
      m.at([0, 0, (BREECH + SCOOP + HYPER_SLIDE_REAR) / 2], null, () => m.front(hSec, HYPER_SLIDE_REAR - BREECH - SCOOP, { bevel: 0.0018 }));
      // Flared armored port rails flanking the oversized ejection port (wide open right side for cannon brass).
      const hLeft = poly([[-SW + 0.001, SY0], [-SW + 0.0075, SY0], [-SW + 0.0075, 0.052], [-HYPER_SW + 0.003, 0.055], [-HYPER_SW, 0.051], [-HYPER_SW, 0.032]], 0.001);
      const hRight = poly([[SW - 0.006, SY0], [SW - 0.001, SY0], [HYPER_SW, 0.032], [HYPER_SW, 0.0385], [SW - 0.006, 0.0385]], 0.001);
      m.at([0, 0, (HYPER_SLIDE_FRONT + BREECH) / 2], null, () => {
        m.front(hLeft, BREECH - HYPER_SLIDE_FRONT + 0.002, { capFront: false, capBack: false });
        m.front(hRight, BREECH - HYPER_SLIDE_FRONT + 0.002, { capFront: false, capBack: false });
      });
      // Brutalist forward-raked armored flank serration cheeks & glowing amber-crimson thermal status strips.
      m.mirror(() => {
        m.use(F.black);
        m.at([HYPER_SW + 0.0001, 0.043, 0.078], null, () => m.box(0.0008, 0.017, 0.068, 0.0002));
        m.use(HYPER_STEEL);
        for (let i = 0; i < 6; i++) {
          const z = 0.05 + i * 0.0112;
          m.at([HYPER_SW + 0.0009, 0.043, z], [-0.42, 0, 0], () => m.box(0.0022, 0.0175, 0.0046, 0.0005));
        }
        // Heavy rear armored cheek fin flaring past the slide face.
        m.at([HYPER_SW - 0.0022, 0.052, HYPER_SLIDE_REAR - 0.006], null, () => m.box(0.0055, 0.016, 0.022, 0.0012));
        // Thermal slit along lower bevel.
        m.use(F.black);
        m.at([HYPER_SW - 0.0004, 0.0315, 0.072], null, () => m.box(0.0008, 0.0036, 0.062, 0.0002));
        m.glow('hyper', () => m.at([HYPER_SW, 0.0315, 0.072], null, () => m.box(0.0005, 0.0016, 0.056, 0)));
      });
      // Brutalist armored rear bulkhead with heavy recoil backplate & oversized firing pin boss.
      m.use(HYPER_STEEL);
      m.at([0, 0.045, HYPER_SLIDE_REAR + 0.0012], null, () => m.box(0.034, 0.026, 0.0032, 0.0008));
      m.use(F.black);
      m.at([0, BORE, HYPER_SLIDE_REAR + 0.0026], null, () => m.cyl(0.0048, 0.0014, 8, 0.0003));
      m.use(HYPER_COPPER);
      m.at([0, BORE, HYPER_SLIDE_REAR + 0.0032], null, () => m.cyl(0.0024, 0.0014, 8, 0.0003));
      breechDetail(m, HYPER_SW - 0.003);
      rearSight(m, REAR_Z + 0.012, HYPER_STEEL);
    });

    // Open reflex sight rides directly on `slide` so it mounts flush and cycles with stock, lightened, and Hyper Mag slides.
    dotLook = openReflex(m, [0, SY1, RMR_Z], { name: 'rmr', scale: 1.12, riser: 0.0062, relief: 0.17, finish: FRAME, accent: NITRIDE, modelScale: S });
    // Breech block behind the face, with the bolt-head detail the part name keeps for the rig.
    m.part('boltHead', [0, BORE, BREECH + 0.006], () => {
      m.use(F.steelDark);
      m.at([0, -0.004, 0.004], null, () => m.box(0.018, 0.014, 0.004, 0.0005));
    });
  }));
  return dotLook;
}

function barrel(m: Mesher): void {
  // Stock barrel + hood (hidden when Lightened Slide or Hyper Mag Rebarrel is fitted).
  m.part('barrelStd', [0, 0, 0], () => {
    m.at([0, BORE, 0], null, () => {
      m.use(F.barrel);
      m.lathe([[0.0106, PORT - 0.002, 0], [0.0106, MUZZLE + 0.004], [0.0098, MUZZLE + 0.0015], [0.0068, MUZZLE + 0.0015, 0]], 18);
      m.use(F.black);
      m.lathe([[0.0068, MUZZLE + 0.0015, 0], [0.0064, MUZZLE + 0.03, 0], [0, MUZZLE + 0.031, 0]], 12);
    });
    // Barrel hood in bright steel: the square block the port shows, with the chamber mouth facing back.
    m.use(STAINLESS);
    const hood = poly([[-0.0128, 0.0355], [0.0128, 0.0355], [0.0128, 0.0595], [-0.0128, 0.0595]], 0.0028);
    m.at([0, 0, (PORT - 0.004 + BREECH) / 2], null, () => m.front(hood, BREECH - PORT + 0.004, { bevel: 0.0012, holes: [circle(0, BORE, ROUND_R * 1.14, 18)] }));
    m.use(F.black);
    m.at([0, BORE, BREECH - 0.054], null, () => m.cyl(ROUND_R * 1.16, 0.002, 14, 0));
    m.at([0, 0.0597, -0.02], null, () => m.box(0.0036, 0.0006, 0.026, 0.0002));
    m.glow('accent', () => m.at([0, 0.0599, -0.02], null, () => m.box(0.0014, 0.0004, 0.022, 0)));
  });

  // Match-grade TiN gold fluted barrel & gleaming stainless guide rod visible through the Lightened Slide's lightning cuts.
  m.part('barrelLight', [0, 0, 0], () => {
    m.at([0, BORE, 0], null, () => {
      m.use(RACE_GOLD);
      m.lathe([[0.0112, PORT - 0.002, 0], [0.0112, MUZZLE + 0.003], [0.0102, MUZZLE + 0.0005], [0.0068, MUZZLE + 0.0005, 0]], 18);
      // Six longitudinal match flutes milled along the exposed barrel length so they flash brightly through the lightning cuts.
      m.use(F.steelDark);
      const fluteLen = PORT - MUZZLE - 0.034;
      const fluteMid = (PORT + MUZZLE) / 2;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        m.at([Math.cos(a) * 0.0108, Math.sin(a) * 0.0108, fluteMid], [0, 0, a], () => m.box(0.0014, 0.0026, fluteLen, 0.0003));
      }
      m.use(F.black);
      m.lathe([[0.0068, MUZZLE + 0.0005, 0], [0.0064, MUZZLE + 0.03, 0], [0, MUZZLE + 0.031, 0]], 12);
    });
    // Full-length stainless competition guide rod visible beneath the barrel through the lower lightning cut edges.
    m.use(STAINLESS);
    m.at([0, 0.031, (PORT + MUZZLE) / 2], null, () => m.cyl(0.0042, PORT - MUZZLE - 0.01, 10, 0.0004));
    // TiN gold match chamber hood in the ejection port.
    m.use(RACE_GOLD);
    const hood = poly([[-0.0128, 0.0355], [0.0128, 0.0355], [0.0128, 0.0595], [-0.0128, 0.0595]], 0.0026);
    m.at([0, 0, (PORT - 0.004 + BREECH) / 2], null, () => m.front(hood, BREECH - PORT + 0.004, { bevel: 0.001, holes: [circle(0, BORE, ROUND_R * 1.14, 16)] }));
    m.use(F.black);
    m.at([0, BORE, BREECH - 0.054], null, () => m.cyl(ROUND_R * 1.16, 0.002, 12, 0));
    m.glow('accent', () => m.at([0, 0.0599, -0.02], null, () => m.box(0.0016, 0.0004, 0.024, 0)));
  });

  // Hyper Mag Rebarrel (`ultramagHyper`): massive brutalist cyberpunk Desert Eagle fixed upper barrel monolith,
  // reverse-raked bulldog chin, vented thermal blast gills, menacing crowned .50-class muzzle, and armored top rib.
  m.part('hyperShroud', [0, 0, 0], () => {
    const zBack = HYPER_SLIDE_FRONT - 0.002; // -0.084
    const zFront = HYPER_MUZZLE; // -0.43
    const bodyLen = zBack - zFront;
    const bodyMid = (zBack + zFront) / 2;

    // Oversized faceted trapezoidal Desert Eagle fixed barrel monolith (stays <= 0.0655 across top so RMR/irons stay razor-clear).
    m.use(HYPER_ARMOR);
    const shroudSec = hyperSection(HYPER_SW, 0.0652);
    m.at([0, 0, bodyMid], null, () => m.front(shroudSec, bodyLen, { bevel: 0.002, holes: [circle(0, BORE, 0.0135, 16)] }));

    // Extended reverse-raked bulldog gas-block chin & weighted under-barrel shroud wrapping forward past the stock frame dust cover.
    m.use(HYPER_ARMOR);
    const chinProfile = poly([
      [MUZZLE + 0.02, SY0 + 0.002], [MUZZLE + 0.02, -0.0285],
      [zFront + 0.036, -0.0285, 0.004], [zFront + 0.004, 0.016, 0.004],
      [zFront, SY0 + 0.002],
    ], 0.0018);
    m.side(chinProfile, FW * 2 + 0.003, { bevel: 0.0018 });
    // Armored ventral picatinny teeth / heat-sink ridges along the bulldog chin underside.
    m.use(HYPER_STEEL);
    for (let i = 0; i < 4; i++) {
      const rz = MUZZLE - 0.008 - i * 0.014;
      m.at([0, -0.0292, rz], null, () => m.box(0.026, 0.0034, 0.0068, 0.0005));
    }

    // Brutalist side expansion cavities + heavy louvered titanium blast-gill plates + glowing thermal core slits.
    const gillA = zBack - 0.022; // -0.106
    const gillB = zFront + 0.036; // -0.394
    const gillMid = (gillA + gillB) / 2;
    const gillLen = gillA - gillB;
    m.mirror(() => {
      // Dark recessed side chamber behind the louvered armor plate.
      m.use(F.black);
      m.at([HYPER_SW - 0.0006, 0.0425, gillMid], null, () => m.box(0.0014, 0.018, gillLen - 0.01, 0));
      // Glowing hot-amber/crimson thermal core strip visible through the forward blast vents.
      m.glow('hyper', () => m.at([HYPER_SW - 0.0002, 0.0425, (gillB + gillMid) / 2 - 0.01], null, () => m.box(0.0008, 0.0065, gillLen * 0.46, 0)));
      // Heavy machined louvered armor flank plate with 5 aggressive forward-slanted vent slots.
      m.use(HYPER_STEEL);
      const flankPlate = poly([
        [gillA, 0.032], [gillA, 0.0525], [gillB + 0.014, 0.0525], [gillB, 0.044], [gillB, 0.032],
      ], 0.0016);
      const vents = slotRow(gillA - 0.026, 0.0425, gillB + 0.032, 0.0425, 5, 0.016, 0.0064, 1.05);
      m.at([HYPER_SW + 0.0008, 0, 0], null, () => m.side(flankPlate, 0.0032, { bevel: 0.0008, holes: vents }));
      // Exposed copper/bronze high-pressure gas-return pipe running along the lower shoulder seam.
      m.use(HYPER_COPPER);
      m.at([HYPER_SW - 0.0032, 0.0278, gillMid - 0.012], null, () => m.cyl(0.0034, gillLen - 0.02, 10, 0.0004));
      // Heavy retention hex bolts anchoring the armored side shroud.
      screwX(m, HYPER_SW + 0.0024, 0.0355, gillA - 0.01, 1, 0.0024, F.steelDark);
      screwX(m, HYPER_SW + 0.0024, 0.0355, gillB + 0.014, 1, 0.0024, F.steelDark);
    });

    // Aggressive top twin-rail deck framing a matte-black anti-glare central rib + dual forward top thermal blast ports.
    m.use(F.black);
    m.at([0, 0.0652, bodyMid], null, () => m.box(0.0165, 0.0012, bodyLen - 0.012, 0));
    m.use(HYPER_STEEL);
    m.mirror(() => {
      // Twin serrated cyber-spine flank ridges along the upper chamfers (below RMR ray cone).
      m.at([0.0108, 0.0655, bodyMid + 0.008], null, () => m.box(0.0042, 0.0022, bodyLen - 0.036, 0.0005));
    });
    // Cross-notched futuristic rail ribs along the mid-spine.
    for (let i = 0; i < 6; i++) {
      const rz = zBack - 0.032 - i * 0.034;
      m.at([0, 0.0655, rz], null, () => m.box(0.016, 0.0018, 0.012, 0.0004));
    }
    // Dual forward top magma-vent compensator ports just behind the front sight crown.
    for (const pz of [zFront + 0.056, zFront + 0.082]) {
      m.use(F.black);
      m.at([0, 0.0653, pz], null, () => m.box(0.0155, 0.0022, 0.016, 0));
      m.glow('hyper', () => m.at([0, 0.0648, pz], null, () => m.box(0.0115, 0.0008, 0.011, 0)));
    }

    // Massive armored .50-class muzzle crown with 4 aggressive machined standoff teeth & deep dark bore.
    m.at([0, BORE, 0], null, () => {
      m.use(HYPER_STEEL);
      m.lathe([
        [0.0154, zFront + 0.014, 0],
        [0.0154, zFront - 0.002, 0.0008],
        [0.0132, zFront - 0.004, 0.0006],
        [0.0108, zFront - 0.004, 0.0004],
        [0.0108, zFront + 0.008, 0],
      ], 16);
      // Four brutalist angled crown standoff prongs around the muzzle face.
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2;
        m.at([Math.cos(a) * 0.0142, Math.sin(a) * 0.0142, zFront - 0.0035], [0, 0, a], () => m.box(0.0046, 0.0052, 0.0095, 0.0006));
      }
      m.use(F.black);
      m.lathe([
        [0.0108, zFront + 0.001, 0],
        [0.0104, zFront + 0.048, 0],
        [0, zFront + 0.05, 0],
      ], 12);
    });

    // Shrouded winged cyber front sight post at HYPER_POST_Z, matching SIGHT_Y.
    m.use(HYPER_STEEL);
    m.at([0, 0, HYPER_POST_Z], null, () => m.side(poly([
      [0.006, 0.064, 0], [0.004, SIGHT_Y + 0.004, 0.0007], [-0.0035, SIGHT_Y + 0.004, 0.001], [-0.01, 0.064, 0],
    ], 0.0008), 0.0052, { bevel: 0.0006 }));
    m.glow('sight', () => m.at([0, SIGHT_Y, HYPER_POST_Z + 0.0042], null, () => m.cyl(0.0017, 0.0008, 8, 0)));

    // Heavy armored breech hood visible through the ejection port.
    m.use(HYPER_STEEL);
    const hood = poly([[-0.0148, 0.0355], [0.0148, 0.0355], [0.0148, 0.0605], [-0.0148, 0.0605]], 0.0022);
    m.at([0, 0, (PORT - 0.012 + BREECH) / 2], null, () => m.front(hood, BREECH - PORT + 0.012, { bevel: 0.0012, holes: [circle(0, BORE, ROUND_R * 1.24, 14)] }));
    m.use(HYPER_COPPER);
    m.at([0, 0.0608, -0.022], null, () => m.box(0.009, 0.0012, 0.032, 0.0003));
    m.use(F.black);
    m.at([0, BORE, BREECH - 0.056], null, () => m.cyl(ROUND_R * 1.24, 0.002, 12, 0));
  });
}

/** Frame outline in side view, flush with the muzzle in front, the beavertail tang behind. */
const FRAME_TOP: P2[] = [
  [MUZZLE, SY0, 0.002], [0.101, SY0, 0.002], [0.107, 0.012, 0.004], [0.125, 0.0, 0.006], [0.118, -0.007, 0.004], [0.1, -0.012, 0.006],
  [0.034, -0.024, 0.004], [-0.004, -0.022, 0.003], [-0.046, -0.028, 0.005], [MUZZLE, -0.028, 0.004],
];

function frame(m: Mesher): void {
  m.use(FRAME);
  m.side(poly(FRAME_TOP, 0.002), CORE * 2, { bevel: 0.0016 });
  // Side plates: everything but the flute, so the flute is a real channel with the core at its floor.
  const plate = poly([
    [MUZZLE, SY0, 0.002], [0.1, SY0, 0.002], [0.106, 0.012, 0.004], [0.11, -0.004, 0.004], [0.096, -0.01, 0.004],
    [0.034, -0.023, 0.004], [-0.004, -0.021, 0.003], [-0.046, -0.028, 0.005], [MUZZLE, -0.028, 0.004],
    [MUZZLE, -0.0005, 0.0015], [-0.112, -0.0005, 0.0068], [-0.104, 0.0075, 0.0001], [-0.112, 0.0155, 0.0068], [MUZZLE, 0.0155, 0.0015],
  ], 0.002);
  m.mirror(() => m.at([CORE + (FW - CORE) / 2 - 0.0002, 0, 0], null, () => m.side(plate, FW - CORE + 0.0004, { bevel: 0.0013 })));
  // The flute floor: a dark cut with a red line, and the counterweight rod riding above it.
  m.use(F.black);
  m.mirror(() => m.at([CORE + 0.0001, 0.0026, -0.22], null, () => m.box(0.0006, 0.0034, 0.22, 0.0002)));
  m.glow('accent', () => m.mirror(() => m.at([CORE + 0.0004, 0.0026, -0.22], null, () => m.box(0.0004, 0.0012, 0.216, 0))));
  m.part('weight', [0, 0.0095, -0.2], () => {
    m.use(STAINLESS);
    m.mirror(() => m.at([CORE + 0.0022, 0, 0], null, () => {
      m.cyl(0.0034, 0.13, 14, 0.0006);
      m.use(F.steelDark);
      for (const z of [-0.061, 0.061]) m.at([0, 0, z], null, () => m.cyl(0.0039, 0.004, 14, 0.0005));
      m.use(STAINLESS);
    }));
  });
  // Magwell mouth under the slide, where the next round comes up.
  m.use(F.black);
  m.at([0, SY0 + 0.0002, FEED_Z - 0.026], null, () => m.box(0.017, 0.0006, 0.056, 0.0002));
  // Controls in bright steel: slide stop on the left (animates on empty reload), an ambidextrous safety, a takedown pin head on the right.
  m.part('slideStop', [0, 0, 0], () => {
    m.use(STAINLESS);
    m.at([-FW - 0.0014, 0, 0], null, () => m.side(poly([
      [-0.08, 0.0145, 0.003], [-0.074, 0.023, 0.002], [-0.034, 0.0235, 0.004], [-0.016, 0.019, 0.003], [-0.02, 0.0115, 0.003], [-0.062, 0.012, 0.004],
    ], 0.001), 0.0028, { bevel: 0.0008 }));
    m.at([-FW - 0.0026, 0.0175, -0.022], [0, Math.PI / 2, 0], () => m.cyl(0.0042, 0.0018, 14, 0.0005));
  });
  m.use(STAINLESS);
  m.mirror(() => {
    m.at([FW + 0.0012, 0, 0], null, () => m.side(poly([
      [0.07, 0.0105, 0.003], [0.074, 0.0215, 0.003], [0.094, 0.0225, 0.003], [0.1, 0.017, 0.002], [0.088, 0.012, 0.003],
    ], 0.001), 0.0026, { bevel: 0.0008 }));
  });
  m.at([FW + 0.0012, 0.0175, -0.022], [0, Math.PI / 2, 0], () => m.cyl(0.0032, 0.0016, 12, 0.0005));
  m.mirror(() => {
    screwX(m, FW + 0.0002, -0.018, MUZZLE + 0.035, 1, 0.0022, F.steelDark);
    screwX(m, FW + 0.0002, -0.018, -0.07, 1, 0.0022, F.steelDark);
  });
  // Magazine release behind the trigger guard.
  m.use(STAINLESS);
  m.at([-CORE - 0.0006, -0.031, 0.036], [0, Math.PI / 2, 0], () => m.cyl(0.0042, 0.003, 14, 0.0006));
}

function guard(m: Mesher): void {
  // A big round bow with a small forward spur at its foot, running back into the front strap.
  const cz = -0.019;
  const cy = -0.045;
  const outer: [number, number][] = [];
  for (let k = 0; k <= 16; k++) {
    const a = Math.PI / 2 + 0.42 + (k / 16) * 2.75;
    outer.push([cz + Math.cos(a) * 0.0285, cy + Math.sin(a) * 0.027]);
    if (k === 11) outer.push([cz - 0.033, cy - 0.027]);
  }
  outer.push([0.03, -0.054], [0.04, -0.036], [0.03, -0.02]);
  const inner: V2[] = [];
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    inner.push([cz + Math.cos(a) * 0.0215, cy + Math.sin(a) * 0.0205]);
  }
  m.use(FRAME);
  m.side(poly(outer, 0.0015), 0.0115, { bevel: 0.0016, holes: [inner], smooth: 30 });
}

function grip(m: Mesher): void {
  const front = curve([[0.034, -0.02], [0.036, -0.045], [0.044, -0.085], [0.054, -0.125], [0.06, -0.143]], 4);
  const back = curve([[0.132, -0.138], [0.124, -0.1], [0.113, -0.055], [0.105, -0.02], [0.1, -0.008]], 4);
  const outline: V2[] = [...front, [0.062, -0.148], [0.131, -0.144], ...back];
  m.use(FRAME);
  m.side(outline, CORE * 2, { bevel: 0.0026, smooth: 50 });
  // Front strap grooves.
  m.use(F.steelDark);
  for (let index = 0; index < 12; index++) {
    const t = index / 11;
    const y = -0.05 - t * 0.085;
    const z = 0.0362 + (-0.05 - y) * 0.24;
    m.at([0, y, z], [-0.25, 0, 0], () => m.box(CORE * 1.7, 0.0018, 0.002, 0.0004));
  }
  // Chunky red panels: a plain rim with a raised textured field, one screw, a thumb relief at the top front.
  const panel = poly([[0.044, -0.022, 0.006], [0.103, -0.016, 0.004], [0.118, -0.07, 0.006], [0.125, -0.134, 0.006], [0.066, -0.138, 0.006], [0.05, -0.07, 0.01]], 0.004);
  const field = poly([[0.052, -0.03, 0.004], [0.099, -0.025, 0.003], [0.112, -0.072, 0.005], [0.118, -0.127, 0.004], [0.071, -0.13, 0.004], [0.058, -0.072, 0.008]], 0.003);
  m.mirror(() => {
    m.use(RED);
    m.at([CORE + 0.0024, 0, 0], null, () => m.side(panel, 0.0054, { bevel: 0.0024 }));
    m.use(RED_TEXTURE);
    m.at([CORE + 0.0052, 0, 0], null, () => m.side(field, 0.0016, { bevel: 0.0006 }));
    screwX(m, CORE + 0.006, -0.112, 0.108, 1, 0.0028, F.steelDark);
  });
}

function magazine(m: Mesher): void {
  m.part('mag', [0, MAG_Y, MAG_Z], () => {
    // The body follows the grip's rake; it only shows when it is out of the gun.
    m.at([0, 0, 0], [-0.26, 0, 0], () => {
      m.use(F.steelDark);
      m.side(poly([[-0.028, 0], [0.028, 0], [0.028, -0.166], [-0.028, -0.166]], 0.002), 0.024, { bevel: 0.001 });
      m.mirror(() => m.at([0.0105, 0.001, 0.004], null, () => m.box(0.003, 0.006, 0.04, 0.0006)));
    });
    // Base pad: frame black with a red sole, standing proud under the grip.
    const pad = () => {
      m.use(FRAME);
      m.side(poly([[-0.036, 0.006], [0.036, 0.006], [0.04, -0.004], [-0.034, -0.005]], 0.003), 0.037, { bevel: 0.0018 });
      m.use(RED);
      m.at([0, -0.0058, 0.002], null, () => m.box(0.03, 0.0018, 0.062, 0.0006));
    };
    m.at([0, -0.166, 0.042], [-0.1, 0, 0], pad);
    // The extended magazine (four more rounds): a ribbed sleeve hangs under the stock pad, a window on the stack in it, and a
    // second pad under that. Built onto the stock one, so the shop's studio, which poses the gun without its clip, shows it right.
    m.part('magExt', [0, 0, 0], () => {
      m.at([0, 0, 0], [-0.26, 0, 0], () => {
        m.use(FRAME);
        m.side(poly([[-0.03, -0.168], [0.03, -0.168], [0.03, -0.222], [-0.03, -0.222]], 0.003), 0.03, { bevel: 0.0016, holes: [rect(-0.012, -0.214, 0.006, -0.18, 0.003)] });
        m.use(F.brass);
        for (let index = 0; index < 3; index++) m.at([0, -0.186 - index * 0.0122, -0.003], null, () => m.box(0.026, 0.0105, 0.02, 0.003));
        m.use(RED);
        m.mirror(() => {
          for (let index = 0; index < 3; index++) m.at([0.0152, -0.176 - index * 0.006, 0.019], null, () => m.box(0.0012, 0.0024, 0.018, 0.0005));
        });
      });
      m.at([0, -0.2185, 0.0582], [-0.1, 0, 0], pad);
    });
    // The rest of the stack under the top round, so the well is never empty when the top one climbs out.
    m.part('stack', [0, FEED_Y - MAG_Y - 0.0144, FEED_Z - MAG_Z + 0.004], () => round(m, ROUND_R, CASE, BULLET));
    m.part('feedRound', [0, FEED_Y - MAG_Y, FEED_Z - MAG_Z], () => round(m, ROUND_R, CASE, BULLET));
  });
}

/**
 * An oversized brutalist offset-monolith suppressor on a heavy barrel stub: eccentric chamfered carbon-weave body hanging deep
 * below the bore so its top stays under the sight line, machined dark-titanium QD locking collar and mid-body structural clamp,
 * vented armor flanks with fluted belly ribs over a recessed red inset line, anti-glare top sight channel, and recessed muzzle crown.
 */
function suppressor(m: Mesher): void {
  m.part('can', [0, BORE, MUZZLE], () => {
    const section = (w: number, top: number, bot: number, cTop: number, cBot: number) => poly([
      [-w + cBot, -bot], [w - cBot, -bot],
      [w, -bot + cBot], [w, top - cTop],
      [w - cTop, top], [-w + cTop, top],
      [-w, top - cTop], [-w, -bot + cBot],
    ], 0.0018, 2);

    // Heavy threaded barrel adapter stub & stainless indexing shoulder emerging from the Ultramag muzzle.
    m.use(F.barrel);
    m.at([0, 0, -0.005], null, () => m.cyl(0.0114, 0.014, 18, 0.0004));
    m.use(STAINLESS);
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
    m.use(STAINLESS);
    m.mirror(() => m.at([CAN_W - 0.001, -0.036, -0.0265], null, () => m.box(0.0018, 0.0085, 0.014, 0.0006)));
    m.mirror(() => screwX(m, CAN_W - 0.0014, -0.003, -0.0265, 1, 0.0022, F.steelDark));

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
      screwX(m, CAN_W + 0.0005, -0.004, zMid, 1, 0.0022, F.steelDark);
      screwX(m, CAN_W + 0.0005, -0.042, zMid, 1, 0.0022, F.steelDark);
    });

    // Heavy stepped front end-cap, angled nose shroud, lower baffle plug detail, and recessed circular muzzle crown.
    const zCap0 = zEnd; // -0.312
    const zCap1 = -CAN_LEN + 0.015; // -0.335
    const zNose = -CAN_LEN + 0.0055; // -0.3445
    m.use(CAN_TITANIUM);
    m.at([0, 0, (zCap0 + zCap1) / 2], null, () => m.front(section(CAN_W, CAN_TOP - 0.0004, CAN_BOT, 0.01, 0.0095), zCap0 - zCap1, { bevel: 0.0018, holes: [circle(0, 0, 0.0098, 20)] }));
    m.mirror(() => {
      screwX(m, CAN_W + 0.0001, -0.004, (zCap0 + zCap1) / 2, 1, 0.0022, F.steelDark);
      screwX(m, CAN_W + 0.0001, -0.04, (zCap0 + zCap1) / 2, 1, 0.0022, F.steelDark);
    });
    m.use(CAN_SHROUD);
    m.at([0, 0, (zCap1 + zNose) / 2 + 0.001], null, () => m.front(section(CAN_W - 0.0024, CAN_TOP - 0.002, CAN_BOT - 0.005, 0.0094, 0.009), zCap1 - zNose + 0.002, { bevel: 0.002, holes: [circle(0, 0, 0.0098, 20)] }));
    // Lower front baffle-chamber plug detail on the deep monolith nose face.
    m.use(F.black);
    m.at([0, -0.033, zNose - 0.0002], null, () => m.box(0.025, 0.019, 0.001, 0));
    m.use(CAN_TITANIUM);
    m.at([0, -0.033, zNose - 0.0009], null, () => m.box(0.02, 0.014, 0.0018, 0.0006));
    m.use(F.steelDark);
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
    m.use(STAINLESS);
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
  });
}

/**
 * A ramjet compensator on the same barrel stub as the can, carrying the gun's own lines forward: over the bore it is the slide's
 * section (its flats, facets and corners) in a darker nitride, under it the frame's width and flute in the frame's black, its foot
 * raked back with a lightening window cut through. Three deep ports cut down through the top, each deeper than the last toward
 * the muzzle, their chambers dark, the rails beside them (the slide's facets) cut down with them so the steps show from the side.
 * A steel crown round the bore.
 */
function compensator(m: Mesher): void {
  m.part('comp', [0, BORE, MUZZLE], () => {
    m.use(F.barrel);
    m.at([0, 0, -0.004], null, () => m.cyl(0.0106, 0.01, 18, 0.0004));
    m.at([0, -BORE, 0], null, () => compBody(m));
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
  m.use(STAINLESS);
  m.at([0, BORE, z1 - 0.0002], null, () => m.lathe([[0.0072, 0.0016, 0], [0.0094, 0.0012], [0.0098, -0.0006], [0.0072, -0.0006, 0]], 22));
  // Under the slide: the frame's width and black, raked back at the front, the flute carried on, a window cut through, two screws.
  const cut = slot(-0.018, -0.0145, -0.05, -0.0145, 0.0055, 10);
  m.use(FRAME);
  m.side(poly([[z0, SY0, 0.002], [z0, -0.028, 0.004], [z1 + 0.017, -0.028, 0.005], [z1, SY0 - 0.006, 0.005], [z1, SY0, 0.002]], 0.002), FW * 2, { bevel: 0.0016, holes: [cut] });
  m.use(F.black);
  m.mirror(() => {
    m.at([FW + 0.0001, 0.0075, (z0 + z1) / 2 + 0.004], null, () => m.box(0.0006, 0.0034, z0 - z1 - 0.014, 0.0002));
    screwX(m, FW + 0.0002, -0.0225, -0.006, 1, 0.0021, F.steelDark);
    screwX(m, FW + 0.0002, -0.0065, -0.006, 1, 0.0021, F.steelDark);
  });
}

/**
 * Flared competition magwell (`ultramagMagwell`): a bevelled brushed-stainless funnel collar wrapping the base of the grip,
 * flaring outward into a wide open mouth round the magazine base pad with a contrasting nitride locking band and dark interior
 * lead-in bevels.
 */
function magwell(m: Mesher): void {
  m.part('magwell', [0, -0.1435, 0.0965], () => m.at([0, 0, 0], [-0.06, 0, 0], () => {
    // Upper locking band hugging the base of the grip frame in gunmetal nitride.
    m.use(NITRIDE);
    m.mirror(() => m.at([0.0222, 0.0055, 0], null, () => m.side(poly([
      [-0.036, -0.003], [0.037, -0.003], [0.035, 0.007, 0.002], [-0.034, 0.007, 0.002],
    ], 0.0012), 0.0046, { bevel: 0.0009 })));
    m.at([0, 0.0055, -0.0345], null, () => m.front(poly([
      [-0.0235, -0.003], [0.0235, -0.003], [0.022, 0.007, 0.002], [-0.022, 0.007, 0.002],
    ], 0.0012), 0.0045, { bevel: 0.0009 }));
    m.at([0, 0.0055, 0.0355], null, () => m.front(poly([
      [-0.0235, -0.003], [0.0235, -0.003], [0.022, 0.007, 0.002], [-0.022, 0.007, 0.002],
    ], 0.0012), 0.005, { bevel: 0.0009 }));

    // Flared brushed-stainless competition skirt: four real sloped walls framing an open hollow mouth around the mag base pad.
    m.use(STAINLESS);
    // Left and right flared side wings.
    m.mirror(() => m.at([0, 0, 0], null, () => {
      const wing = poly([
        [0.0195, 0.0035], [0.0242, 0.0035, 0.0014], [0.0282, -0.0075, 0.0024], [0.0268, -0.0105, 0.0014],
        [0.0202, -0.0105, 0.001], [0.0188, -0.0035, 0.0012],
      ], 0.001);
      m.at([0, 0, 0.0005], null, () => m.front(wing, 0.08, { bevel: 0.0014 }));
    }));
    // Front flared apron lip with sweeping lower chamfer.
    const frontLip = poly([
      [-0.0355, 0.0035], [-0.031, 0.0035], [-0.032, -0.004], [-0.035, -0.0105, 0.0015],
      [-0.0415, -0.0105, 0.002], [-0.0422, -0.0065, 0.0025], [-0.0385, 0.002, 0.0018],
    ], 0.001);
    m.side(frontLip, 0.053, { bevel: 0.0014 });
    // Rear flared heel ramp.
    const rearLip = poly([
      [0.032, 0.0035], [0.0375, 0.0035, 0.0015], [0.0425, -0.0065, 0.0025], [0.0412, -0.0105, 0.0018],
      [0.035, -0.0105, 0.0012], [0.033, -0.004],
    ], 0.001);
    m.side(rearLip, 0.053, { bevel: 0.0014 });

    // Subtle red anodized competition accent stripe inlaid along the outer skirt flanks + rear retention screw.
    m.use(RED);
    m.mirror(() => m.at([0.0266, -0.0052, 0.0005], [0, 0, 0.3], () => m.box(0.0009, 0.0024, 0.058, 0.0003)));
    m.mirror(() => screwX(m, 0.0242, 0.0045, 0.024, 1, 0.0019, F.steelDark));

    // Dark recessed funnel throat liner inside the skirt mouth.
    m.use(F.black);
    m.at([0, -0.004, 0.0005], null, () => m.front(rect(-0.0192, -0.0055, 0.0192, 0.0055, 0.002), 0.068, { bevel: 0 }));
  }));
}

/** A laser module under the dust cover: a squared housing on a clamp, the lens and its pinpoint, two pressure pads. */
function laser(m: Mesher): void {
  m.part('lam', [0, -0.028, -0.236], () => m.scaled(1.25, () => {
    m.use(FRAME);
    m.at([0, -0.003, 0], null, () => m.box(0.03, 0.006, 0.062, 0.0012, 0.002));
    m.side(poly([[0.032, -0.005], [0.032, -0.02, 0.004], [-0.026, -0.022, 0.004], [-0.034, -0.012, 0.004], [-0.034, -0.005]], 0.0015), 0.028, { bevel: 0.0018 });
    m.use(NITRIDE);
    m.mirror(() => m.at([0.0142, 0, 0], null, () => m.side(poly([[0.026, -0.008], [0.026, -0.018], [-0.022, -0.019], [-0.026, -0.012], [-0.026, -0.008]], 0.0012), 0.0016, { bevel: 0.0005 })));
    m.use(STAINLESS);
    m.mirror(() => m.at([0.0148, -0.0135, 0.02], null, () => m.box(0.0016, 0.006, 0.008, 0.0005)));
    // The lens in a black bezel on the front face, and beside it the dark eye of the second emitter.
    m.use(F.black);
    m.at([-0.006, -0.0135, -0.0345], null, () => m.cyl(0.0058, 0.003, 18, 0.0005));
    m.at([0.0075, -0.0135, -0.0345], null, () => m.cyl(0.0034, 0.003, 14, 0.0004));
    m.glass(() => m.at([-0.006, -0.0135, -0.0362], null, () => m.cyl(0.0046, 0.0006, 18, 0)));
    m.glow('laser', () => m.at([-0.006, -0.0135, -0.0366], null, () => m.cyl(0.0011, 0.0003, 10, 0)));
  }));
}

function buildUltramag(kit: Kit): { model: Model; dotLook: NonNullable<ViewDef['mods']>['ultramagDot']; shieldLook: NonNullable<ViewDef['mods']>['ultramagShield'] } {
  const m = kit.mesher();
  m.bevel = 0.0012;
  frame(m);
  guard(m);
  grip(m);
  barrel(m);
  const dotLook = slide(m);
  magazine(m);
  magwell(m);
  suppressor(m);
  compensator(m);
  laser(m);
  // The shop's weapon light (weapons/mods.ts LIGHT_GUNS), hidden until fitted: on the dust cover's left, as the laser has the rail.
  weaponLight(m, [-0.0333, -0.0089, -0.2396], -Math.PI / 2, 0.95);
  // Hooked hammer, cocked: the spur curls back over the web of the hand.
  m.part('hammer', [0, 0.013, 0.111], () => {
    m.use(STAINLESS);
    m.side(poly([
      [-0.005, -0.006, 0.002], [0.005, -0.006, 0.002], [0.008, 0.005, 0.002], [0.017, 0.01, 0.004], [0.026, 0.019, 0.003],
      [0.024, 0.023, 0.001], [0.019, 0.019, 0.003], [0.008, 0.0165, 0.004], [-0.004, 0.012, 0.003],
    ], 0.001), 0.0085, { bevel: 0.0012 });
    m.use(F.black);
    m.at([0, 0.006, 0.002], null, () => m.side(circle(0, 0, 0.0028, 12), 0.0088, { bevel: 0.0004 }));
  });
  m.part('trigger', [0, -0.022, -0.006], () => {
    m.part('triggerStd', [0, 0, 0], () => {
      m.use(STAINLESS);
      m.side(poly([[-0.0035, 0.002], [0.004, 0.002], [0.0015, -0.012, 0.004], [0.006, -0.027, 0.002], [0.0025, -0.0285, 0.001], [-0.004, -0.014, 0.005]], 0.001), 0.0068, { bevel: 0.0008 });
    });
    // Competition flat skeletonized hair trigger (`ultramagTrigger`): straight anodized red shoe with machined weight-relief holes.
    m.part('triggerRace', [0, 0, 0], () => {
      m.use(RED);
      const blade = poly([
        [-0.0032, 0.002], [0.0038, 0.002], [0.0036, -0.0282, 0.001], [-0.0036, -0.0282, 0.001],
      ], 0.0008);
      const holes = [circle(0.0002, -0.007, 0.0018, 10), circle(0.0002, -0.0145, 0.0018, 10), circle(0.0002, -0.022, 0.0018, 10)];
      m.side(blade, 0.0066, { bevel: 0.0007, holes });
      m.use(STAINLESS);
      m.at([0, -0.013, -0.0038], null, () => m.box(0.0074, 0.0275, 0.0014, 0.0003));
    });
  });
  shrink(m.tree, S);
  // Built after `shrink` so the shared ballistic riot shield keeps its true 1:1 scale across all four pistols.
  const shieldLook = buildRiotShield(m);
  const model = new Model(m, kit.mats, {
    glows: {
      sight: [0xff6a1a, 7], rear: [0xffe2c4, 2], accent: [0xff2a1c, 3.2],
      hyper: [0xff5814, 4.2], laser: [0xff3020, 7], dot: OPTIC_GLOWS.dot, torch: TORCH,
    },
  });
  model.socket('muzzle', k([0, BORE, MUZZLE - 0.004]));
  // Parented to `can` and `comp` so shifting them forward on Hyper Mag Rebarrel carries their active muzzle sockets with them.
  model.socket('muzzleCan', k([0, 0, -CAN_LEN - 0.002]), [0, 0, 0], 'can');
  model.socket('muzzleComp', k([0, 0, -COMP_LEN - 0.002]), [0, 0, 0], 'comp');
  model.socket('muzzleHyper', k([0, BORE, HYPER_MUZZLE - 0.004]));
  // The laser's lens (laser(): the part's pivot and its 1.25 scale), facing down the bore.
  model.socket('laser', k([-0.0075, -0.028 - 0.0135 * 1.25, -0.236 - 0.0367 * 1.25]));
  model.socket('eject', k([SW + 0.004, BORE + 0.014, -0.022]));
  model.hand('gripR', k([0.024, -0.07, 0.077]), [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.pistolSupport('gripL', k([-0.034, -0.072, 0.07]));
  model.hand('magHold', k([-0.017, -0.1, 0.022]), [-0.3, 0.1, -0.95], [0.9, -0.1, -0.35], 'mag');
  model.hand('boltHold', k([-0.023, 0.0, 0.07]), [-0.5, -0.2, -0.8], [0.8, -0.3, -0.5], 'slide');
  model.hand('slideReleaseHold', k([-0.038, -0.022, 0.018]), [-0.2, -0.35, -0.92], [0.95, 0, -0.3]);
  attachRiotShieldHand(model);
  return { model, dotLook, shieldLook };
}

/** Scales a built mesh tree about the origin: every vertex and every part's pivot. Normals keep under a uniform scale. */
function shrink(node: PartNode, s: number): void {
  node.pivot.multiplyScalar(s);
  for (const layer of node.layers.values()) for (let i = 0; i < layer.p.length; i++) layer.p[i] = layer.p[i]! * s;
  for (const child of node.children) shrink(child, s);
}

/** Fire-cycle timing, seconds after the shot: back, hang, home. Done well inside the 0.36 s interval. */
const BACK_END = 0.04;
const HOME_START = 0.13;
const HOME_END = 0.245;

function clip(a: Anim): void {
  const parts = a.parts;
  const time = a.sinceFire;
  const reload = a.reload;
  const fromEmpty = a.reloadFromEmpty || a.mag <= 0;
  const lightSlide = a.mods?.has('ultramagSlide') === true;
  const hairTrigger = a.mods?.has('ultramagTrigger') === true;
  const hyper = a.mods?.has('ultramagHyper') === true;

  // Lightened Slide snaps back & home in 56% of stock time; Hyper Mag Rebarrel runs a heavier, longer, slower cycle.
  const cycleScale = lightSlide ? ULTRAMAG_SLIDE.cycle : hyper ? 1.28 : 1;
  const backEnd = BACK_END * cycleScale;
  const homeStart = HOME_START * cycleScale;
  const homeEnd = HOME_END * cycleScale;
  const travel = hyper ? TRAVEL * 1.18 : TRAVEL;

  const fired = a.shots > 0 && time < (hyper ? 0.5 : homeEnd + 0.04) && reload < 0;
  const cycling = a.shots > 0 && time < homeEnd + 0.02 && reload < 0;
  // Slide position, 0 home to 1 at full travel, and how far the round has been stripped forward (0 in the magazine).
  let back = cycling ? outQuad(seg(time, 0.004 * cycleScale, backEnd)) * (1 - inOut(seg(time, homeStart, homeEnd))) : 0;
  let lift = inOut(seg(time, backEnd + 0.01 * cycleScale, 0.11 * cycleScale));
  let feeding = cycling && a.mag > 0 && time >= backEnd && time < homeEnd;
  // An empty magazine locks the slide open.
  if (a.mag <= 0 && reload < 0) back = a.shots > 0 && time < backEnd ? outQuad(seg(time, 0.004 * cycleScale, backEnd)) : 1;
  if (reload >= 0) {
    if (fromEmpty) {
      // Locked open until the off hand clicks the slide release at 0.80, stripping the top round into the chamber.
      const closing = inOut(seg(reload, 0.8, 0.91));
      back = 1 - closing;
      lift = inOut(seg(reload, 0.72, 0.8));
      feeding = reload >= 0.72 && reload < 0.91;
    } else {
      // Tactical reload (round already chambered): slide stays closed, no racking.
      back = 0;
      feeding = false;
    }
  }
  parts.slide!.position.z += back * travel * S;
  parts.weight!.position.z -= back * (hyper ? 0.032 : 0.026) * S;
  parts.hammer!.rotation.x += back * 0.42;
  const cartridge = parts.feedRound!;
  // At rest the slide covers the top round, so it can always show while there is one.
  const reloadShown = fromEmpty ? reload >= 0.5 : reload >= 0.44;
  cartridge.visible = reload >= 0.2 ? reloadShown : a.mag > 0;
  parts.stack!.visible = reload >= 0.2 ? reloadShown : a.mag > 1;
  if (feeding) {
    // The spring throws it up a touch over the bore line, nose high, while the slide hangs, where the eye sees it through the
    // open top with the gun held level; then the breech face strips it forward, down onto the line and home.
    const home = 1 - back;
    const ramp = inOut(seg(home, 0, 0.4));
    cartridge.position.y += (lift * (BORE + 0.002 - FEED_Y) - ramp * 0.002) * S;
    cartridge.position.z -= home * TRAVEL * S;
    cartridge.rotation.x += 0.16 * lift * (1 - inOut(seg(home, 0.15, 0.55)));
  }
  pullTrigger(a, hairTrigger ? 0.032 : 0.06, hairTrigger ? 0.24 : 0.36);
  // The irons' three dots go dark under a fitted optic, so only its dot shows in the window.
  const irons = a.mods?.has('ultramagDot') ? 0 : 1;
  a.glow('sight', irons);
  a.glow('rear', irons);
  a.glow('accent', 1 + (cycling ? (1 - Math.min(1, time / homeEnd)) * 1.6 : 0));
  a.glow('hyper', 0.85 + (fired ? Math.exp(-time / 0.24) * 3.8 : 0) + a.heat * 1.8);
  if (fired) {
    // A compensator's ports hold recoil down (`COMP.flip`); the slide still runs its whole cycle.
    const comp = a.mods?.has('ultramagComp') ? COMP.flip : 1;
    if (hyper) {
      // Hyper Mag Rebarrel: violent hand-cannon muzzle flip, massive wrist kick, slight roll, and slower authoritative settle.
      const env = (time < 0.026 ? outQuad(time / 0.026) : Math.exp(-(time - 0.026) / 0.135)) * (1 - a.aim * 0.42) * comp;
      const rollSign = a.shots % 2 === 0 ? 1 : -1;
      a.gunR.x += env * 0.34;
      a.gunR.z += env * 0.055 * rollSign;
      a.gunP.z += env * 0.052;
      a.gunP.y += env * 0.018;
    } else {
      const decay = lightSlide ? 0.052 : 0.07;
      const raceFlat = lightSlide ? 0.88 : 1;
      const flip = (time < 0.02 ? outQuad(time / 0.02) : Math.exp(-(time - 0.02) / decay)) * (1 - a.aim * 0.5) * comp * raceFlat;
      a.gunR.x += flip * 0.12;
      a.gunP.z += flip * 0.022;
      a.gunP.y += flip * 0.006;
    }
  }
  if (a.draw < 1) {
    const lower = 1 - outCubic(a.draw);
    a.gunP.y -= lower * 0.1;
    a.gunP.z += lower * 0.07;
    a.gunR.x += lower * 0.6;
  }
  if (reload >= 0) {
    const mag = parts.mag!;
    const hand = a.left;
    hand.fingerRate = 44;
    if (fromEmpty) {
      // Empty reload: swap mag while slide is locked open, then thumb the stainless slide stop to chamber the top round.
      // Foley: out at 0.05, in at 0.50, slide release at 0.80.
      const away = inQuad(seg(reload, 0.05, 0.2)) * (1 - outCubic(seg(reload, 0.36, 0.51)));
      mag.position.y -= away * 0.34;
      mag.position.z += away * 0.09;
      if (reload > 0.22 && reload < 0.34) mag.visible = false;
      const seat = reload >= 0.505 ? thud(seg(reload, 0.505, 0.62)) : 0;
      const click = hold(reload, 0.74, 0.79, 0.81, 0.86);
      parts.slideStop!.position.y -= click * 0.003 * S;
      const drop = reload >= 0.8 ? thud(seg(reload, 0.8, 0.92)) : 0;

      const present = hold(reload, 0, 0.12, 0.88, 1);
      a.gunR.z -= present * 0.44;
      a.gunR.x += present * 0.16 + seat * 0.06 - drop * 0.05;
      a.gunR.y += present * 0.1;
      a.gunP.x -= present * 0.04;
      a.gunP.y += present * 0.044 + seat * 0.01;
      a.gunP.z += present * 0.05 + drop * 0.014;

      hand.to('magHold', inOut(seg(reload, 0, 0.06)));
      hand.to('pouchL', inOut(seg(reload, 0.12, 0.24)));
      hand.to('magHold', inOut(seg(reload, 0.3, 0.44)));
      hand.to('slideReleaseHold', inOut(seg(reload, 0.6, 0.74)));
      hand.to('gripL', inOut(seg(reload, 0.84, 0.97)));
      hand.shape(HANDS.cup, hold(reload, 0.26, 0.38, 0.55, 0.62));
      hand.shape(HANDS.radio, hold(reload, 0.66, 0.74, 0.82, 0.88));
    } else {
      // Tactical reload (round already chambered): quick magazine swap only, slide stays closed.
      // Foley: out at 0.06, in at 0.64.
      const away = inQuad(seg(reload, 0.06, 0.24)) * (1 - outCubic(seg(reload, 0.44, 0.64)));
      mag.position.y -= away * 0.34;
      mag.position.z += away * 0.09;
      if (reload > 0.26 && reload < 0.41) mag.visible = false;
      const seat = reload >= 0.64 ? thud(seg(reload, 0.64, 0.78)) : 0;

      const present = hold(reload, 0, 0.14, 0.8, 0.98);
      a.gunR.z -= present * 0.42;
      a.gunR.x += present * 0.15 + seat * 0.06;
      a.gunR.y += present * 0.08;
      a.gunP.x -= present * 0.036;
      a.gunP.y += present * 0.04 + seat * 0.01;
      a.gunP.z += present * 0.045;

      hand.to('magHold', inOut(seg(reload, 0, 0.07)));
      hand.to('pouchL', inOut(seg(reload, 0.14, 0.28)));
      hand.to('magHold', inOut(seg(reload, 0.36, 0.52)));
      hand.to('gripL', inOut(seg(reload, 0.72, 0.96)));
      hand.shape(HANDS.cup, hold(reload, 0.32, 0.46, 0.68, 0.76));
    }
  }
  animateRiotShield(a, 'ultramagShield');
}

export function ultramagDef(kit: Kit): ViewDef {
  const { model, dotLook, shieldLook } = buildUltramag(kit);
  const hyperShift = (HYPER_MUZZLE - MUZZLE) * S;
  return {
    id: 'ultramag', model,
    pos: [0.13, -0.138, -0.41], rot: [0.02, 0.06, 0],
    sight: k([0, SIGHT_Y, POST_Z + 0.0042]), rear: k([0, SIGHT_Y, REAR_Z]), relief: 0.66,
    mods: {
      ultramagShield: shieldLook,
      // Muzzle mods precede ultramagHyper so muzzleCan / muzzleComp win when paired with Hyper Mag (riding forward via alsoMoves).
      ultramagCan: { part: 'can', muzzle: 'muzzleCan' },
      // Level, low-profile open reflex dot on the eye line with clear unobstructed glass and lower-1/3 iron witness.
      // Precedes ultramagHyper so the RMR sight picture wins over Hyper Mag's extended irons when both are fitted.
      ultramagDot: dotLook,
      ultramagLam: { part: 'lam', laser: 'laser' },
      ultramagMag: { part: 'magExt' },
      ultramagMagwell: { part: 'magwell' },
      ultramagComp: { part: 'comp', muzzle: 'muzzleComp', flip: COMP.flip },
      ultramagLight: { part: 'light' },
      ultramagSlide: { part: 'slideLight', also: 'barrelLight', hides: ['slideStd', 'barrelStd'] },
      ultramagTrigger: { part: 'triggerRace', hides: 'triggerStd' },
      ultramagHyper: {
        part: 'hyperShroud',
        also: 'slideHyper',
        hides: ['slideStd', 'barrelStd'],
        muzzle: 'muzzleHyper',
        sight: k([0, SIGHT_Y, HYPER_POST_Z + 0.0042]),
        rear: k([0, SIGHT_Y, REAR_Z + 0.012]),
        relief: 0.66,
        alsoMoves: [
          { part: 'can', z: hyperShift },
          { part: 'comp', z: hyperShift },
        ],
      },
    },
    // Damped near critical, so the kick settles without the muzzle dipping below level on the rebound. Straight up and back:
    // no yaw, no roll.
    recoil: { back: 0.05, lift: 0.022, pitch: 0.19, yaw: 0, roll: 0, omega: 24, zeta: 0.8 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.pistolSupport },
    heatPerShot: 0.06, animate: clip,
  };
}
