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
 * The Hyper Mag Rebarrel swaps the whole upper for the Twin Tail (`hyperShroud`, `slideHyper`): brushed stainless slabs with a
 * jaw past the muzzle, a roof split by a sighting trench, and two raked fins at the back. The compensator worn with it is its
 * own (`compHyper`), and it brings the suppressor a barrel stub (`canHyper`) and the reflex sight a cradle (`rmrHyper`).
 * Authored a tenth larger than it is built: the whole mesh is scaled by `S` before it becomes a model, so every number below is in the authored size and `k()` scales the rest.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher, type PartNode, type V3 } from '../kit/mesher';
import { circle, curve, ngon, poly, rect, slot, slotRow, type P2, type V2 } from '../kit/shapes';
import { Solid, cut, type Pocket } from '../kit/solid';
import { hexX, screwX } from '../kit/details';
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
/**
 * Hyper Mag Rebarrel, the Twin Tail. Three stacked slabs in front: a jaw `JAW_W` half wide over the whole frame that runs on
 * past the muzzle to `HYPER_NOSE`, a middle slab `HW` half wide whose front face is the muzzle (`HYPER_MUZZLE`), and a twin
 * rib on top. Behind the seam (`HYPER_SEAM`) the slide: upright flanks to the shoulder (`SHOULDER`), then a roof that slopes
 * in to two crests (`CREST` high, `CREST_X` out) with a V trench between them down to `TRENCH`. At the back the crests rise
 * into fins (`FIN`), the trench squares off into a channel between them, and the rear sight sits in it.
 */
const HYPER_MUZZLE = -0.374;
const HYPER_NOSE = -0.402;
const HYPER_SEAM = -0.084;
const HW = 0.03;
const JAW_W = 0.033;
const JAW_TOP = 0.019;
const JAW_BOT = -0.042;
const MID_TOP = 0.058;
const SHOULDER = 0.034;
const CREST = 0.078;
const CREST_X = 0.01;
const TRENCH = 0.069;
const FIN = 0.09;
/** The Twin Tail's sight line (the three bars sit on it), the rear sight's back face and the front blade's bar. */
const HYPER_SIGHT_Y = 0.0835;
const HYPER_REAR_Z = 0.085;
const HYPER_POST_Z = -0.3127;
/** Where the reflex sight sits on the Twin Tail: on a cradle across both crests, ahead of the fins. */
const HYPER_RMR_Y = 0.0728;
const HYPER_RMR_Z = 0.021;
/** How far behind the jaw's nose the suppressor's mount point sits: its collar's back face then stands a millimetre off the nose. */
const HYPER_CAN_GAP = 0.0045;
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
/**
 * Hyper Mag Rebarrel: brushed stainless for the slabs, a bright silver against the stock slide's grey nitride, and a dark
 * gunmetal for what stands on it or shows through it (sights, the barrel), a shade paler for the plates inlaid in it.
 */
const HYPER_STEEL: Finish = { color: 0xa6adb5, rough: 0.27, metal: 1, wear: 0.06, kind: Kind.satin };
const HYPER_DARK: Finish = { color: 0x22262c, rough: 0.42, metal: 0.82, wear: 0.3 };
/** The inlaid plates: the same gunmetal a shade paler, so a plate reads as a plate and not as a hole. */
const HYPER_PLATE: Finish = { color: 0x39404a, rough: 0.36, metal: 0.88, wear: 0.2, kind: Kind.satin };

/** Slide section, seen from behind: flat sides, a steep facet, then a rounded top flat. */
function slideSection(): V2[] {
  return poly([
    [-SW + 0.0016, SY0], [SW - 0.0016, SY0], [SW, SY0 + 0.005], [SW, 0.053], [SW - 0.0042, 0.0635, 0.003],
    [SW - 0.0085, SY1, 0.004], [-SW + 0.0085, SY1, 0.004], [-SW + 0.0042, 0.0635, 0.003], [-SW, 0.053], [-SW, SY0 + 0.005],
  ], 0.0016);
}

/**
 * The Twin Tail is authored in millimetres wherever a shape is a list of corners: `P` a point, `O` a flat outline with its
 * corners cut (kit/solid.ts `cut`; a third number is that corner's own cut, 0 leaves it sharp).
 */
const P = (x: number, y: number, z: number): V3 => [x / 1000, y / 1000, z / 1000];
const O = (pts: readonly (readonly [number, number, number?])[], c: number): V2[] =>
  cut(pts.map(p => [p[0] / 1000, p[1] / 1000, p[2] === undefined ? undefined : p[2] / 1000] as const), c / 1000);
/** Every edge of the Twin Tail's slabs is cut this wide: a hard chamfer, never an arc. */
const HC = 0.0008;
/** Half width of the Twin Tail's roof at height `y`, millimetres: from the shoulder in to the crest. */
const roofX = (y: number): number => (HW - ((y / 1000 - SHOULDER) * (HW - CREST_X)) / (CREST - SHOULDER)) * 1000;
const across = (p: V3): V3 => [-p[0], p[1], p[2]];
/** A face of a solid and its mirror image across the gun's middle, pockets and all. */
function both(solid: Solid, loop: readonly V3[], out: V3, pockets: readonly Pocket[] = []): void {
  solid.face(loop, out, pockets);
  solid.face(loop.map(across), across(out), pockets.map(p => ({ ...p, loop: p.loop.map(across) })));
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

    // Hyper Mag Rebarrel (`ultramagHyper`): the Twin Tail's slide, which runs behind the fixed barrel block.
    m.part('slideHyper', [0, 0, 0], () => hyperSlide(m));

    // Open reflex sight rides directly on `slide` so it mounts flush and cycles with stock, lightened, and Hyper Mag slides.
    // On the Twin Tail it moves forward and up on to a cradle of its own (`rmrHyper`, shown with the Hyper Mag).
    dotLook = openReflex(m, [0, SY1, RMR_Z], {
      name: 'rmr', scale: 1.12, riser: 0.0062, relief: 0.17, finish: FRAME, accent: NITRIDE, modelScale: S, extra: () => hyperCradle(m),
    });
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

  // Hyper Mag Rebarrel (`ultramagHyper`): the fixed barrel block, from the slide's front to the jaw's nose.
  m.part('hyperShroud', [0, 0, 0], () => hyperShroud(m));
}

/**
 * The Twin Tail's slide, in the slide's frame, one faceted solid from the seam to the tail. A ring round the barrel hood at
 * its front; the port behind that, the whole roof cut away down to a rail each side; then the roof again: two slopes up to
 * twin crests with the V trench between them, four raked cuts in each slope. From `zr` the crests climb into the fins and
 * the trench squares off into a channel between them, where the rear sight sits, so the eye looks down the trench. The back
 * is one raked face (top forward) with a wing swept forward each side, and a dark plate over the firing pin.
 */
function hyperSlide(m: Mesher): void {
  const hw = HW * 1000, sh = SHOULDER * 1000, cr = CREST * 1000, cx = CREST_X * 1000, tr = TRENCH * 1000, fin = FIN * 1000;
  const y0 = SY0 * 1000;
  /** The seam, the port's two ends, where the crests start to climb, the crease's foot on the shoulder, and the two ends of the fin's top edge. */
  const zf = HYPER_SEAM * 1000, zp0 = -74, zp1 = -10, zr = 48, zs = 62, zt = 68, ze = 86;
  /** The tunnel the barrel hood runs in (half width, roof), the port rails' top, and the fin's tip: a knife edge over the channel's wall. */
  const ti = 13.5, tt = 61.5, rt = 50, rx = roofX(rt), fo = cx;
  /** The back face's rake: top forward, 20 mm over its height. */
  const rake = (y: number): number => ze + (fin - y) * (20 / 66);
  const A = P(fo, fin, ze);
  const G = P(fo, 58, rake(58));
  const C = P(hw, sh, 94);
  // The wings' plane, through the fin's tip, the back face's edge and the shoulder's end: where the flank's foot meets it.
  const wn: V3 = [
    (G[1] - A[1]) * (C[2] - A[2]) - (G[2] - A[2]) * (C[1] - A[1]),
    (G[2] - A[2]) * (C[0] - A[0]) - (G[0] - A[0]) * (C[2] - A[2]),
    (G[0] - A[0]) * (C[1] - A[1]) - (G[1] - A[1]) * (C[0] - A[0]),
  ];
  const wing = (x: number, y: number): V3 => [x / 1000, y / 1000, A[2] - (wn[0] * (x / 1000 - A[0]) + wn[1] * (y / 1000 - A[1])) / wn[2]];
  const B1 = wing(hw - 1.5, y0);
  const B2 = wing(hw, y0 + 1.5);
  const E = P(fo, y0, rake(y0));

  // Details cut into the faces. A point on the roof slope at `t` down it from the crest, and on the fin's outer face.
  const roof = (z: number, t: number): V3 => P(cx + (hw - cx) * t, cr - (cr - sh) * t, z);
  const finFace = (t: number, back: number): V3 => P(fo + (hw - fo) * t, fin - (fin - sh) * t, ze + 8 * t - back);
  const gills: Pocket[] = [3, 15, 27, 39].map(z => ({
    loop: [roof(z - 9, 0.15), roof(z - 3.4, 0.15), roof(z + 6, 0.84), roof(z + 0.4, 0.84)], depth: 0.0022, rim: 0.0005,
  }));
  const finLine: Pocket = { loop: [finFace(0.14, 4.2), finFace(0.14, 3.5), finFace(0.86, 3.5), finFace(0.86, 4.2)], depth: 0.0005, rim: 0.0003, glow: 'hyper' };
  const flankLine: Pocket = { loop: [P(hw, 28.2, -6), P(hw, 28.2, 58), P(hw, 28.9, 58), P(hw, 28.9, -6)], depth: 0.0005, rim: 0.0003, glow: 'hyper' };
  const floorLine: Pocket = { loop: [P(-0.4, tr, 50), P(0.4, tr, 50), P(0.4, tr, 72), P(-0.4, tr, 72)], depth: 0.0004, rim: 0.0003, glow: 'hyper' };
  const pinPlate: Pocket = {
    loop: ([[-5, 30], [5, 30], [5, 50], [2.6, 54], [-2.6, 54], [-5, 50]] as const).map(([x, y]) => P(x, y, rake(y))),
    depth: 0.0007, rim: 0.0005, floor: HYPER_PLATE,
  };

  const s = new Solid();
  // Underneath, the foot's chamfer and the upright flank.
  s.face([
    P(ti, y0, zf), P(hw - 1.5, y0, zf), B1, E, across(E), across(B1), P(-hw + 1.5, y0, zf), P(-ti, y0, zf), P(-ti, y0, zp1), P(ti, y0, zp1),
  ], [0, -1, 0]);
  both(s, [P(hw - 1.5, y0, zf), P(hw, y0 + 1.5, zf), B2, B1], [1, -1, 0]);
  both(s, [P(hw, y0 + 1.5, zf), P(hw, sh, zf), P(hw, sh, zs), C, B2], [1, 0, 0], [flankLine]);
  // The roof slope, the port cut out of it, and the crease it folds along into the fin.
  both(s, [
    P(hw, sh, zf), P(hw, sh, zs), P(cx, cr, zr), P(cx, cr, zp1), P(rx, rt, zp1), P(rx, rt, zp0), P(cx, cr, zp0), P(cx, cr, zf),
  ], [1, 0.5, 0], gills);
  both(s, [P(hw, sh, zs), P(fo, fin, zt), P(cx, cr, zr)], [1, 0.4, 0]);
  both(s, [P(hw, sh, zs), C, A, P(fo, fin, zt)], [1, 0.4, 0], [finLine]);
  // The channel between the fins: its walls, its floor, and the end of the V trench that opens into it.
  both(s, [P(cx, cr, zr), P(cx, fin, zt), A, P(cx, tr, rake(tr)), P(cx, tr, zr)], [-1, 0, 0]);
  s.face([P(-cx, tr, zr), P(0, tr, zr), P(cx, tr, zr), P(cx, tr, rake(tr)), P(-cx, tr, rake(tr))], [0, 1, 0], [floorLine]);
  both(s, [P(0, tr, zr), P(cx, tr, zr), P(cx, cr, zr)], [0, 0, 1]);
  // The V trench, ahead of the port and behind it.
  both(s, [P(0, tr, zf), P(cx, cr, zf), P(cx, cr, zp0), P(0, tr, zp0)], [-1, 1, 0]);
  both(s, [P(0, tr, zp1), P(cx, cr, zp1), P(cx, cr, zr), P(0, tr, zr)], [-1, 1, 0]);
  // The port: a rail each side, the tunnel under the ring, and the three upright faces.
  both(s, [P(ti, rt, zp0), P(rx, rt, zp0), P(rx, rt, zp1), P(ti, rt, zp1)], [0, 1, 0]);
  both(s, [P(ti, y0, zf), P(ti, tt, zf), P(ti, tt, zp0), P(ti, rt, zp0), P(ti, rt, zp1), P(ti, y0, zp1)], [-1, 0, 0]);
  s.face([P(-ti, tt, zf), P(ti, tt, zf), P(ti, tt, zp0), P(-ti, tt, zp0)], [0, -1, 0]);
  s.face([
    P(ti, y0, zf), P(hw - 1.5, y0, zf), P(hw, y0 + 1.5, zf), P(hw, sh, zf), P(cx, cr, zf), P(0, tr, zf), P(-cx, cr, zf),
    P(-hw, sh, zf), P(-hw, y0 + 1.5, zf), P(-hw + 1.5, y0, zf), P(-ti, y0, zf), P(-ti, tt, zf), P(ti, tt, zf),
  ], [0, 0, -1]);
  s.face([
    P(ti, rt, zp0), P(rx, rt, zp0), P(cx, cr, zp0), P(0, tr, zp0), P(-cx, cr, zp0), P(-rx, rt, zp0), P(-ti, rt, zp0), P(-ti, tt, zp0), P(ti, tt, zp0),
  ], [0, 0, 1]);
  s.face([
    P(-ti, y0, zp1), P(ti, y0, zp1), P(ti, rt, zp1), P(rx, rt, zp1), P(cx, cr, zp1), P(0, tr, zp1), P(-cx, cr, zp1), P(-rx, rt, zp1), P(-ti, rt, zp1),
  ], [0, 0, -1]);
  // The back: the raked face between the fins' trailing edges, a wing each side, and the foot under each wing.
  const F0 = P(cx, tr, rake(tr));
  s.face([across(E), E, G, F0, across(F0), across(G)], [0, 0.3, 1], [pinPlate]);
  both(s, [A, F0, G, B1, B2, C], [1, 0, 1]);
  both(s, [G, E, B1], [0.3, 0.2, 1]);
  s.build(m, HYPER_STEEL, HC);

  // The thin line of light down the trench's root, ahead of the channel's.
  m.glow('hyper', () => m.at([0, TRENCH + 0.0002, 0.035], null, () => m.box(0.0008, 0.0005, 0.026, 0)));
  // The firing pin's cap on its plate, square to the raked back.
  m.use(STAINLESS);
  m.at([0, 0.04, rake(40) / 1000 - 0.0002], [-Math.atan(20 / 66), 0, 0], () => m.cyl(0.0022, 0.0016, 8, 0.0004));

  // The rear sight, a dark block let into the channel: an ear each side of a square notch, a bar of light on each.
  m.use(HYPER_DARK);
  m.at([0, 0, HYPER_REAR_Z - 0.0055], null, () => m.front(O([
    [-9.7, tr, 0], [9.7, tr, 0], [9.7, 85.4], [8.3, 87], [2.8, 87, 0.3], [2.8, 80.5, 0.5], [-2.8, 80.5, 0.5], [-2.8, 87, 0.3], [-8.3, 87], [-9.7, 85.4],
  ], 0.6), 0.011, { bevel: 0.0007, smooth: 2 }));
  m.glow('hyperRear', () => m.mirror(() => m.at([0.0057, HYPER_SIGHT_Y, HYPER_REAR_Z + 0.0001], null, () => m.box(0.0011, 0.0034, 0.0004, 0))));
}

/**
 * The Twin Tail's fixed barrel block: three stacked slabs, each shorter than the one under it. The jaw wraps the whole frame
 * and runs on past the muzzle, a window through each flank onto the frame's flute and its counterweight rod. The middle slab
 * carries the barrel (its front face is the muzzle), a dark name plate inlaid in each flank and two raked ports ahead of it.
 * The rib on top is split by the same V trench as the slide, slotted down both sides, with the front sight standing in the
 * trench. Where the slide's roof slope meets the block it fades out as a facet on the slab and one on the rib. Behind the
 * block the barrel's hood runs back into the slide.
 */
function hyperShroud(m: Mesher): void {
  const hw = HW * 1000, sh = SHOULDER * 1000, cr = CREST * 1000, cx = CREST_X * 1000, tr = TRENCH * 1000;
  const zm = HYPER_MUZZLE * 1000, zn = HYPER_NOSE * 1000, zs = HYPER_SEAM * 1000;
  const jt = JAW_TOP * 1000, jb = JAW_BOT * 1000, mt = MID_TOP * 1000;
  /** Where the slide's roof slope crosses the slab's top, and the rib's flank. */
  const fx = roofX(mt);
  const rw = 13, ry = sh + ((hw - rw) * (cr - sh)) / (hw - cx);

  // The jaw: one slab the frame's whole width and more, its window cut right through on to the flute.
  m.use(HYPER_STEEL);
  m.side(O([[zn, jt, 5], [zs - 2, jt], [zs - 2, 9.5], [-64, 9.5], [-64, -12], [-104, jb], [zn, jb, 9]], 1), JAW_W * 2, {
    bevel: 0.0022, smooth: 2, holes: [O([[-338, 11.5], [-128, 11.5], [-121.5, 5, 0], [-128, -1.5], [-338, -1.5]], 1.4)],
  });
  m.mirror(() => {
    hexX(m, JAW_W, -0.014, -0.384, 1, 0.0026, HYPER_DARK);
    hexX(m, JAW_W, -0.014, -0.362, 1, 0.0026, HYPER_DARK);
    hexX(m, JAW_W, -0.003, -0.076, 1, 0.0021, HYPER_DARK);
    // The panel line where the nose piece bolts on.
    m.use(F.black);
    m.at([JAW_W + 0.0001, -0.013, -0.35], null, () => m.box(0.0004, 0.046, 0.0005, 0));
  });
  // Lettering only where the kit has its decal sheet (a test's bare kit has none).
  if (m.decals.serial) m.at([-JAW_W - 0.0003, -0.0275, -0.262], [0, -Math.PI / 2, 0], () => m.decal('serial', 0.062, 0.007, 0x3d444c));

  // The middle slab.
  const name = (x: number): V3[] => [P(x, 24.5, -322), P(x, 24.5, -164), P(x, 49.5, -173), P(x, 49.5, -331)];
  const flank: Pocket[] = [
    { loop: name(hw), depth: 0.0008, rim: 0.0006, floor: HYPER_PLATE },
    ...[-362, -346].map(z => ({ loop: [P(hw, 24, z), P(hw, 24, z + 8), P(hw, 51, z + 2), P(hw, 51, z - 6)], depth: 0.005, rim: 0.0005 })),
    { loop: [P(hw, 21.3, -330), P(hw, 21.3, -280), P(hw, 22, -280), P(hw, 22, -330)], depth: 0.0005, rim: 0.0003, glow: 'hyper' },
  ];
  const bore: Pocket = { loop: circle(0, BORE, 0.0072, 20).map(([x, y]) => [x, y, zm / 1000] as V3), depth: 0.04, rim: 0.0003 };
  const mid = new Solid();
  both(mid, [P(hw, jt, zm), P(hw, mt - 2, zm), P(hw, mt, zm + 2), P(hw, mt, -200), P(hw, sh, zs), P(hw, jt, zs)], [1, 0, 0], flank);
  mid.face([P(-hw, jt, zm), P(hw, jt, zm), P(hw, mt - 2, zm), P(-hw, mt - 2, zm)], [0, 0, -1], [bore]);
  mid.face([P(-hw, mt - 2, zm), P(hw, mt - 2, zm), P(hw, mt, zm + 2), P(-hw, mt, zm + 2)], [0, 1, -1]);
  mid.face([P(-hw, mt, zm + 2), P(hw, mt, zm + 2), P(hw, mt, -200), P(fx, mt, zs), P(-fx, mt, zs), P(-hw, mt, -200)], [0, 1, 0]);
  both(mid, [P(hw, mt, -200), P(hw, sh, zs), P(fx, mt, zs)], [1, 1, 0]);
  mid.face([P(-hw, jt, zs), P(hw, jt, zs), P(hw, sh, zs), P(fx, mt, zs), P(-fx, mt, zs), P(-hw, sh, zs)], [0, 0, 1]);
  mid.face([P(-hw, jt, zm), P(hw, jt, zm), P(hw, jt, zs), P(-hw, jt, zs)], [0, -1, 0]);
  mid.build(m, HYPER_STEEL, HC);
  if (m.decals.hypermag) {
    m.at([-HW + 0.0007, 0.037, -0.2475], [0, -Math.PI / 2, 0], () => m.decal('hypermag', 0.085, 0.02, 0xe2e6ea));
    m.at([HW - 0.0007, 0.037, -0.2475], [0, Math.PI / 2, 0], () => m.decal('hypermag', 0.085, 0.02, 0xe2e6ea));
  }

  // The rib: the roof's crests and trench carried forward to the front sight, slotted down each flank.
  const z0 = -330, z1 = -324;
  const x72 = roofX(72), v72 = ((72 - tr) * cx) / (cr - tr);
  const slots: Pocket[] = [];
  for (let index = 0; index < 7; index++) {
    const z = -308 + index * 24;
    slots.push({ loop: [P(rw, 61.2, z), P(rw, 61.2, z + 14), P(rw, 68.4, z + 11), P(rw, 68.4, z - 3)], depth: 0.0025, rim: 0.0004 });
  }
  const rib = new Solid();
  both(rib, [P(0, tr, z0), P(v72, 72, z0), P(cx, cr, z1), P(cx, cr, zs), P(0, tr, zs)], [-1, 1, 0]);
  both(rib, [P(cx, cr, z1), P(x72, 72, z0), P(rw, ry, z0), P(rw, ry, zs), P(cx, cr, zs)], [1, 0.5, 0]);
  both(rib, [P(rw, ry, z0), P(rw, mt, z0), P(rw, mt, -150), P(rw, ry, zs)], [1, 0, 0], slots);
  both(rib, [P(rw, mt, -150), P(fx, mt, zs), P(rw, ry, zs)], [1, 1, 0]);
  both(rib, [P(v72, 72, z0), P(x72, 72, z0), P(cx, cr, z1)], [0, 1, -1]);
  rib.face([
    P(-rw, mt, z0), P(rw, mt, z0), P(rw, ry, z0), P(x72, 72, z0), P(v72, 72, z0), P(0, tr, z0), P(-v72, 72, z0), P(-x72, 72, z0), P(-rw, ry, z0),
  ], [0, 0, -1]);
  rib.face([P(-fx, mt, zs), P(fx, mt, zs), P(rw, ry, zs), P(cx, cr, zs), P(0, tr, zs), P(-cx, cr, zs), P(-rw, ry, zs)], [0, 0, 1]);
  rib.face([P(-rw, mt, z0), P(rw, mt, z0), P(rw, mt, -150), P(fx, mt, zs), P(-fx, mt, zs), P(-rw, mt, -150)], [0, -1, 0]);
  rib.build(m, HYPER_STEEL, HC);

  // The front sight: a dark blade standing in the trench, a bar of light up its back.
  m.use(HYPER_DARK);
  m.side(O([[-326, tr + 0.5, 0], [-324.4, 87], [-314, 87], [-308, tr + 0.5, 0]], 0.5), 0.0046, { bevel: 0.0006, smooth: 2 });
  m.glow('sight', () => m.at([0, HYPER_SIGHT_Y, HYPER_POST_Z + 0.0002], [-0.32, 0, 0], () => m.box(0.0011, 0.0034, 0.0004, 0)));

  // The barrel's end: eight dark flats standing out of the slab's face, round only at the bore.
  m.use(HYPER_DARK);
  m.at([0, 0, HYPER_MUZZLE + 0.003], null, () => m.front(ngon(0, BORE, 0.0112, 8, Math.PI / 8), 0.01, {
    bevel: 0.0008, smooth: 2, holes: [circle(0, BORE, 0.007, 20)],
  }));

  // Behind the block: the barrel's hood, which the slide's ring runs back over, a brass band round it where the port shows it,
  // a thin line of light along its top, and the lug under it down to the frame.
  m.use(HYPER_DARK);
  m.at([0, 0, -0.0505], null, () => m.front(O([[-12.8, 35.5], [12.8, 35.5], [12.8, 59.8], [-12.8, 59.8]], 2.6), 0.083, { bevel: 0.001, smooth: 2 }));
  m.use(F.brass);
  m.at([0, 0, -0.024], null, () => m.front(O([[-13.1, 35.2], [13.1, 35.2], [13.1, 60.1], [-13.1, 60.1]], 2.7), 0.004, { bevel: 0.0005, smooth: 2 }));
  m.use(F.black);
  m.at([0, 0.06, -0.052], null, () => m.box(0.003, 0.0006, 0.036, 0.0002));
  m.glow('hyper', () => m.at([0, 0.0602, -0.052], null, () => m.box(0.0009, 0.0004, 0.032, 0)));
  m.use(F.steelDark);
  m.side(O([[-92, 24.2, 0], [-32, 24.2, 0], [-22, 35.6, 0], [-92, 35.6, 0]], 1), 0.018, { bevel: 0.001, smooth: 2 });
}

/**
 * The reflex sight's seat on the Twin Tail (part `rmrHyper`, inside the sight's own part, shown with the Hyper Mag): a dark
 * cradle across both crests ahead of the fins, an ear clamped down each roof slope, the trench running on under it as a
 * tunnel. The sight's own plate drops into its top, so the dot sits just over the fins' tips. Built where the Hyper Mag
 * moves the sight to (`HYPER_RMR_Y`, `HYPER_RMR_Z`).
 */
function hyperCradle(m: Mesher): void {
  m.part('rmrHyper', [0, 0, 0], () => m.at([0, -HYPER_RMR_Y, -HYPER_RMR_Z], null, () => {
    const half: [number, number, number?][] = [[3.33, 72, 0], [17.5, 61.5, 0], [19.3, 62.9], [15.6, 71], [15.6, 77.8], [14.5, 78.9]];
    const outline = O([...half, ...half.map(([x, y, c]) => [-x, y, c] as [number, number, number?]).reverse()], 0.7);
    m.use(HYPER_DARK);
    m.at([0, 0, HYPER_RMR_Z], null, () => m.front(outline, 0.05, { bevel: 0.001, smooth: 2 }));
    m.mirror(() => {
      for (const z of [-0.016, 0.016]) hexX(m, 0.0156, 0.0746, HYPER_RMR_Z + z, 1, 0.0019, F.steelDark);
    });
  }));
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
function compensator(m: Mesher): void {
  m.part('comp', [0, BORE, MUZZLE], () => {
    m.use(F.barrel);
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
 * The Twin Tail's own compensator (shown in the stock one's place while both are fitted), in the slide's frame: y from the
 * frame's origin, z from the muzzle face. It carries the block's stacked slabs on: an upper block the middle slab's section,
 * bolted to its face and seated on the jaw's step, and under it a chin the jaw's width that hangs in front of the jaw's nose
 * and sticks out past the upper block, two raked slots cut through it. The upper block is three walls round the bore with two chambers between
 * them, each open through the top and through both flanks, so the gas leaves up and sideways; only a floor under the
 * chambers and a rail along each top corner join the walls.
 */
function hyperCompBody(m: Mesher): void {
  const z0 = -0.0008;
  const zw = -0.072;
  const z1 = -COMP_LEN;
  /** Its seat on the jaw's step, the side ports' sill and lintel, and the top ports' half width. */
  const low = JAW_TOP * 1000 + 0.5;
  const top = MID_TOP * 1000;
  const cw = 30.5;
  const sill = 0.0285;
  const lintel = 0.0455;
  const tw = 13;
  const span = (a: number, b: number, fn: () => void) => m.at([0, 0, (a + b) / 2], null, fn);
  const section = O([[-cw, low, 1.5], [cw, low, 1.5], [cw, top, 5], [-cw, top, 5]], 1);
  const floor = O([[-cw, low, 1.5], [cw, low, 1.5], [cw, sill * 1000, 0], [-cw, sill * 1000, 0]], 0);
  const rail = O([[cw, lintel * 1000, 0], [cw, top - 5, 0], [cw - 5, top, 0], [tw, top, 0.6], [tw, top - 4.5, 0.6], [cw - 6, lintel * 1000, 0]], 0);
  const walls: [number, number][] = [[z0, -0.011], [-0.0365, -0.0445], [-0.064, zw]];
  const chambers: [number, number][] = [[-0.011, -0.0365], [-0.0445, -0.064]];
  m.use(HYPER_STEEL);
  for (const [a, b] of walls) span(a, b, () => m.front(section, a - b, { bevel: 0.0014, smooth: 2, holes: [circle(0, BORE, 0.0092, 18)] }));
  for (const [a, b] of chambers) {
    span(a, b, () => {
      m.front(floor, a - b + 0.003, { smooth: 2, capFront: false, capBack: false });
      m.mirror(() => m.front(rail, a - b + 0.003, { smooth: 2, capFront: false, capBack: false }));
    });
  }
  // The chambers dark inside, a rim's width in from every edge so the chamfers stay bright; a thin line of light on each sill.
  for (const [a, b] of chambers) {
    const length = a - b - 0.004;
    m.use(F.black);
    m.at([0, sill + 0.0003, (a + b) / 2], null, () => m.box(cw * 0.002 - 0.006, 0.0006, length, 0.0001));
    // On the walls, either side of the bore: it stays open from the muzzle back to the barrel.
    for (const z of [a - 0.0016, b + 0.0016]) {
      m.mirror(() => m.at([(0.011 + cw / 1000 - 0.003) / 2, (sill + lintel) / 2, z], null, () => m.box(cw / 1000 - 0.003 - 0.011, lintel - sill - 0.003, 0.0006, 0.0001)));
    }
    m.glow('hyper', () => m.mirror(() => m.at([cw / 1000 - 0.002, sill + 0.0009, (a + b) / 2], null, () => m.box(0.0005, 0.0007, length - 0.004, 0))));
  }
  // The crown: a dark ring set into the front wall round the bore.
  m.use(HYPER_DARK);
  m.at([0, BORE, zw - 0.0002], null, () => m.lathe([[0.0092, 0.0016, 0], [0.0116, 0.0012], [0.012, -0.0006], [0.0092, -0.0006, 0]], 20));
  // The chin, hung in front of the jaw's nose.
  const nose = (HYPER_NOSE - HYPER_MUZZLE) * 1000 - 1.5;
  m.use(HYPER_STEEL);
  m.side(O([[nose, 23.5, 0], [z1 * 1000, 23.5, 2.5], [z1 * 1000, -38, 11], [nose, -38, 2]], 1), JAW_W * 2, {
    bevel: 0.002, smooth: 2,
    // Two raked slots through it, the pair in the slab's flank carried on.
    holes: [-44, -60].map(z => O([[z, -26], [z + 9, -26], [z + 3, 12], [z - 6, 12]], 1.4)),
  });
  // The bolts that hold it to the slab's face and the jaw's nose.
  m.mirror(() => {
    hexX(m, cw / 1000, 0.038, -0.0058, 1, 0.0023, HYPER_DARK);
    hexX(m, JAW_W, -0.0325, nose / 1000 - 0.0045, 1, 0.0021, HYPER_DARK);
    hexX(m, JAW_W, 0.018, nose / 1000 - 0.0045, 1, 0.0021, HYPER_DARK);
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
      // Dim as built, which is how the shop's studio and a dropped gun show it: the clip flares it with the shot.
      hyper: [0xff5814, 1.2], hyperRear: [0xff6a1a, 4], laser: [0xff3020, 7], dot: OPTIC_GLOWS.dot, torch: TORCH,
    },
  });
  model.socket('muzzle', k([0, BORE, MUZZLE - 0.004]));
  // Parented to `can` and `comp` so shifting them forward on Hyper Mag Rebarrel carries their active muzzle sockets with them.
  model.socket('muzzleCan', k([0, 0, -CAN_LEN - 0.002]), [0, 0, 0], 'can');
  model.socket('muzzleComp', k([0, 0, -COMP_LEN - 0.002]), [0, 0, 0], 'comp');
  model.socket('muzzleHyper', k([0, BORE, HYPER_MUZZLE - 0.004]));
  // The laser's lens (laser(): the part's pivot and its 1.25 scale), facing down the bore.
  // On the module's own part, so it goes where the Hyper Mag's jaw moves the module.
  model.socket('laser', k([-0.0075, -0.0135 * 1.25, -0.0367 * 1.25]), [0, 0, 0], 'lam');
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
  a.glow('hyperRear', irons);
  a.glow('accent', 1 + (cycling ? (1 - Math.min(1, time / homeEnd)) * 1.6 : 0));
  // The Hyper Mag's thin lines are a dim ember at rest, as the shop's studio shows them, and flare with the shot.
  a.glow('hyper', 0.9 + (fired ? Math.exp(-time / 0.2) * 14 : 0) + a.heat * 5);
  if (fired) {
    // A compensator's ports hold recoil down (`COMP.flip`); the slide still runs its whole cycle.
    const comp = a.mods?.has('ultramagComp') ? COMP.flip : 1;
    if (hyper) {
      // Hyper Mag Rebarrel: a violent flip and a hard shove back, straight up and back with no roll, and a slower settle.
      const env = (time < 0.026 ? outQuad(time / 0.026) : Math.exp(-(time - 0.026) / 0.135)) * (1 - a.aim * 0.42) * comp;
      a.gunR.x += env * 0.34;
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
      // With the compensator fitted too, the Hyper Mag's own body (`compHyper`) shows on the stub in the stock one's place; with
      // the suppressor, the barrel stub that reaches it (`canHyper`); with the reflex sight, its cradle (`rmrHyper`).
      ultramagHyper: {
        part: 'hyperShroud',
        also: ['slideHyper', 'compHyper', 'canHyper', 'rmrHyper'],
        hides: ['slideStd', 'barrelStd', 'compStd'],
        muzzle: 'muzzleHyper',
        sight: k([0, HYPER_SIGHT_Y, HYPER_POST_Z]),
        rear: k([0, HYPER_SIGHT_Y, HYPER_REAR_Z]),
        relief: 0.66,
        alsoMoves: [
          // The compensator bolts to the middle slab's face; the suppressor butts against the jaw's nose, further out.
          { part: 'comp', z: (HYPER_MUZZLE - MUZZLE) * S },
          { part: 'can', z: (HYPER_NOSE + HYPER_CAN_GAP - MUZZLE) * S },
          // The weapon light clamps to the jaw's left flank, under its window; the laser hangs under the jaw.
          { part: 'light', x: -(JAW_W - FW) * S, y: -0.016 * S },
          { part: 'lam', y: (JAW_BOT + 0.028) * S },
          // The reflex sight goes forward and up on to its cradle, and its dot with it (rig.ts moves a sight with its part).
          { part: 'rmr', y: (HYPER_RMR_Y - SY1) * S, z: (HYPER_RMR_Z - RMR_Z) * S },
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
