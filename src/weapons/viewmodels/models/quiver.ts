/**
 * The Quiver: four carbon launch tubes held in ceramic yokes. The tracker on the left flank shows the payload,
 * ammunition and marks. Each tube loads from the front on its own push.
 *
 * Mod support (`quiverParts.ts`, `quiverParts2.ts`): all 33 Quiver mods across 9 slots — six-tube pod (`twin` / `comb` / `ring`), 24-cell
 * micro-missile pod, MANPADS SAM total model conversion, 4 warhead nose & flank kits, MIRV bus, 2 seeker sights, 3 motors,
 * overcharge capacitor bank, and 2 helix muzzle assemblies.
 *
 * Origin at the top of the rear grip. The block rides above it on the shoulder. Tubes are numbered as they fire: 0 top
 * left, 1 top right, 2 bottom left, 3 bottom right, seen from behind, and each has its own muzzle socket.
 */
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import type { Mesher } from '../kit/mesher';
import { circle, curve, poly, rect, type V2 } from '../kit/shapes';
import { screwX } from '../kit/details';
import { bump, hold, inOut, inQuad, outCubic, seg, thud } from '../curves';
import type { ModId } from '../../../core/gameplay';
import type { Anim, ViewDef } from '../def';
import { HANDS } from '../poses';
import { pullTrigger } from './common';
import { bakeModAo } from './modAo';
import {
  AXIS, BELLY, BORE, BOX_TUBES, FACE, HALF, MICRO_CELLS, MICRO_GROUPS, MOUNT, QUIVER_PUSH, REAR, ROUND_Z, SAM,
  SIX_TUBES, TOP, quiverOvercharge, sixKind, type SixKind,
} from './quiverSpec';
import {
  ORD_MOUNT_SHIFT, SHELL, SLATE, consoleFace, vanes, attachRoundWarheads, buildBoxPodAttachments, buildDeckMods, buildMicroPod, buildOrdMods,
  buildSamLauncher, buildSightMods, buildSixPod, optDecal, quiverAoPasses, warheadAlso,
} from './quiverParts';

/** Local offsets of the bare 4-tube block relative to `[0, AXIS]`. */
const TUBES: readonly (readonly [number, number])[] = BOX_TUBES.map(([x, y]) => [x, y - AXIS]);
/** How far out of the face a front-loaded round starts a reload. */
const OUT = 0.465;

function housing(m: Mesher): void {
  const mid = (REAR + FACE) / 2;
  const length = REAR - FACE;
  const frame = poly([[-HALF, -0.044], [-0.044, -HALF], [0.044, -HALF], [HALF, -0.044],
    [HALF, 0.044], [0.044, HALF], [-0.044, HALF], [-HALF, 0.044]], 0.007, 1);
  m.at([0, AXIS, mid], null, () => {
    // Each bore is open the full length, including the two yokes.
    for (const [x, y] of TUBES) {
      m.at([x, y, 0], null, () => {
        m.use(F.carbon);
        m.lathe([[0.027, length / 2, 0], [0.027, -length / 2, 0]], 16);
        m.use(F.black);
        m.lathe([[BORE, -length / 2, 0], [BORE, length / 2, 0]], 16);
        m.use(F.steel);
        m.lathe([[0.027, -0.343, 0], [0.028, -0.358], [0.026, -0.365], [BORE, -0.365], [BORE, -0.344, 0]], 16, { chamfer: 0 });
        m.use(F.barrel);
        m.lathe([[BORE, 0.344, 0], [0.026, 0.373], [0.028, 0.371], [0.027, 0.344, 0]], 16, { chamfer: 0 });
      });
    }
    const holes = TUBES.map(([x, y]) => circle(x, y, 0.027, 16));
    for (const z of [-0.34, 0.34]) {
      m.use(SHELL);
      m.at([0, 0, z], null, () => m.front(frame, 0.022, { bevel: 0.001, holes }));
    }
    m.mirror(() => {
      // Cross-braces tie the collars into the upper accessory track and the lower grip rail.
      m.use(SLATE);
      m.at([0.059, 0, 0], null, () =>
        m.side(poly([[-0.336, -0.041], [-0.229, -0.018], [0.151, -0.018], [0.336, -0.041],
          [0.336, 0.041], [0.157, 0.023], [-0.229, 0.023], [-0.336, 0.041]], 0.012, 1), 0.008, { bevel: 0.0015 }));
      vanes(m, 0.064, 0, 0.203);
      m.use(SHELL);
      m.at([0.042, 0.051, 0], [0, 0, -0.59], () =>
        m.top(poly([[-0.016, -0.336], [0.016, -0.312], [0.016, 0.295], [-0.016, 0.336]], 0.005, 1), 0.007,
          { bevel: 0.0012, holes: [-0.28, -0.084, 0.112].map(z => rect(-0.01, z, 0.01, z + 0.156, 0.005, 1)) }));
      m.use(F.yellow);
      for (const z of [-0.249, 0.088]) m.at([0.029, 0.029, z], null, () =>
        m.lathe([[0.027, 0.014, 0], [0.028, 0.011], [0.028, -0.011], [0.027, -0.014, 0]], 14, { chamfer: 0 }));
    });
    m.use(SLATE);
    for (const y of [-0.056, 0.056]) m.at([0, y, 0], null, () => m.top(rect(-0.025, -0.34, 0.025, 0.34, 0.008, 1), 0.01, { bevel: 0.001 }));
    m.use(F.anodizedGrey);
    m.at([0, 0.061, 0], null, () => m.top(rect(-0.012, -0.32, 0.012, 0.32, 0.004, 1), 0.003, { bevel: 0.0007,
      holes: [-0.274, -0.154, -0.034, 0.086, 0.206].map(z => rect(-0.006, z, 0.006, z + 0.072, 0.003, 1)) }));
  });
  m.at([-0.0633, AXIS, -0.336], [0, -Math.PI / 2, 0], () => optDecal(m, 'quiver', 0.126, 0.026, 0xe7edf2));
}

/** The painter: an armoured tracker on the left flank with a lens forward, four lock lamps and a screen facing the shooter. */
function painter(m: Mesher): void {
  m.part('painter', [0, 0, 0], () => {
    m.at([-HALF - 0.032, AXIS + 0.02, -0.12], null, () => {
      m.use(F.anodized);
      m.at([0.022, -0.01, 0], null, () => m.box(0.02, 0.016, 0.08, 0.002));
      m.use(SLATE);
      m.front(poly([[-0.024, -0.012], [-0.015, -0.024], [0.018, -0.024], [0.024, -0.014],
        [0.024, 0.023], [0.015, 0.032], [-0.012, 0.032], [-0.024, 0.019]], 0.005, 1), 0.217, { bevel: 0.002 });
      m.use(F.black);
      m.at([-0.024, 0, 0], null, () => m.side(rect(-0.092, -0.012, 0.082, 0.017, 0.004, 1), 0.004, { bevel: 0.001 }));
      m.use(SHELL);
      m.at([-0.027, 0, 0], null, () => m.side(rect(-0.095, -0.013, 0.085, 0.018, 0.005, 1), 0.005, {
        bevel: 0.001, holes: [-0.08, -0.05, -0.02, 0.01, 0.04].map(z => rect(z, -0.008, z + 0.02, 0.012, 0.003, 1)),
      }));
      screwX(m, -0.03, 0.003, 0.073, -1, 0.003);
      // The seeker's lens, hooded (hidden when `quiverWide` fits its wider phased-array seeker head).
      m.part('painterLens', [0, 0.004, -0.11], () => {
        m.use(F.rubber);
        m.lathe([[0.019, 0.004, 0], [0.021, 0.0], [0.021, -0.022], [0.0185, -0.024], [0.016, -0.014, 0]], 22);
        m.glass(() => m.at([0, 0, -0.008], null, () => m.cyl(0.016, 0.0008, 20, 0)));
      });
      m.at([0, 0.004, 0.108], null, () => consoleFace(m));
    });
  });
}

/** Shared fire-control lower: rear pistol grip, fire-control box, trigger guard & arming lever (kept on ALL launchers). */
function rearGrip(m: Mesher): void {
  m.use(F.parkerized);
  m.side(poly([[0.1, 0.034], [0.1, 0.0, 0.006], [0.088, -0.012, 0.006], [-0.075, -0.012, 0.006], [-0.1, 0.034]], 0.003), 0.044, { bevel: 0.002 });
  m.use(F.polymerStipple);
  const front = curve([[0.02, -0.01], [0.021, -0.036], [0.028, -0.06], [0.036, -0.082], [0.044, -0.112]], 4);
  const back = curve([[0.098, -0.112], [0.094, -0.08], [0.086, -0.045], [0.08, -0.01]], 4);
  m.side([...front, [0.046, -0.118], [0.096, -0.118], ...back], 0.032, { bevel: 0.0036, smooth: 50 });
  m.use(F.polymer);
  m.side(poly([[-0.036, -0.012], [-0.04, -0.03, 0.006], [-0.024, -0.042, 0.008], [0.03, -0.042, 0.008], [0.05, -0.016, 0.004], [0.05, -0.012]], 0.002), 0.0125, {
    bevel: 0.0013,
    holes: [poly([[-0.031, -0.014], [-0.033, -0.028, 0.005], [-0.021, -0.0365, 0.005], [0.022, -0.0365, 0.005], [0.041, -0.0155, 0.003], [0.042, -0.014]], 0.002)],
  });
  // Arming lever, red, on the left.
  m.part('lever', [-0.0235, 0.014, 0.01], () => {
    m.use(F.red);
    m.at([0, 0, 0], [0, Math.PI / 2, 0], () => m.cyl(0.006, 0.0032, 14));
    m.at([-0.0018, 0, -0.012], null, () => m.box(0.0028, 0.0052, 0.024, 0.0009));
  });
}

/** Bare foregrip & rear shoulder rest (shared by box, six-tube, and micro pods; replaced by SAM's own inside `samUnit`). */
function boxForeAndRest(m: Mesher): void {
  m.part('boxFore', [0, 0, 0], () => {
    m.use(F.parkerized);
    m.at([0, BELLY - 0.008, -0.27], null, () => m.box(0.034, 0.016, 0.04, 0.002, 0.004));
    m.use(F.polymerStipple);
    m.at([0, BELLY - 0.016, -0.27], null, () => m.side(foreGrip(), 0.03, { bevel: 0.0036, smooth: 50 }));
    m.use(F.rubber);
    m.at([0, BELLY - 0.008, 0.12], null, () => m.side(poly([[0.08, 0.006], [0.08, -0.008, 0.006], [0.066, -0.022, 0.008], [-0.066, -0.022, 0.008], [-0.08, -0.008, 0.006], [-0.08, 0.006]], 0.002), 0.05, { bevel: 0.003 }));
  });
}

function foreGrip(): V2[] {
  const f = curve([[-0.018, 0], [-0.021, -0.03], [-0.022, -0.06], [-0.018, -0.096]], 4);
  const b = curve([[0.022, -0.096], [0.024, -0.06], [0.022, -0.03], [0.018, 0]], 4);
  return [...f, ...b];
}

/** One seeker round, along its tube: a grey body, a yellow band and an olive nose that shows in the mouth. */
function rounds(m: Mesher): void {
  TUBES.forEach(([x, y], i) => {
    m.part(`round${i}`, [x, AXIS + y, ROUND_Z], () => {
      m.use(F.anodizedGrey);
      m.lathe([[0.019, 0.2, 0], [0.0215, 0.196], [0.0215, -0.1, 0]], 18);
      // Fins folded flat at the tail, so the hand pushing it in has something to push.
      m.use(F.steelDark);
      for (let k = 0; k < 4; k++) m.at([0, 0, 0.17], [0, 0, (k / 4) * Math.PI * 2 + Math.PI / 4], () => m.at([0.02, 0, 0], null, () => m.box(0.006, 0.002, 0.05, 0)));
      m.use(F.yellow);
      m.lathe([[0.0215, -0.1, 0], [0.0218, -0.112], [0.0215, -0.118, 0]], 18, { chamfer: 0 });
      m.use({ ...F.olive, color: 0x597183 });
      const nose: [number, number, number?][] = [[0.0215, -0.118, 0]];
      for (let k = 1; k <= 6; k++) {
        const t = k / 6;
        nose.push([0.019 * (1 - t ** 1.6) + 0.003, -0.118 - t * 0.06, 0]);
      }
      m.lathe(nose, 14, { chamfer: 0, smooth: 40 });
      // The seeker's glass eye in the tip.
      m.glass(() => m.at([0, 0, -0.179], null, () => m.cyl(0.0034, 0.002, 10, 0)));
      // Warhead nose caps (`noseClusterBox${i}`, etc.), hidden until their warhead mod is fitted.
      attachRoundWarheads(m, `Box${i}`, -0.118, 1);
    });
  });
}

function buildQuiver(kit: Kit, kind: SixKind): Model {
  const m = kit.mesher();
  m.bevel = 0.0016;
  rearGrip(m);
  m.part('trigger', [0, -0.0125, -0.002], () => {
    m.use(F.steelDark);
    m.side(poly([[-0.0035, 0.002], [0.0035, 0.002], [0.002, -0.009, 0.002], [0.0038, -0.0205, 0.0015], [0.0005, -0.0215, 0.001], [-0.0035, -0.0095, 0.003]], 0.001), 0.0065, { bevel: 0.0007 });
  });

  // `boxLauncher` groups everything replaced by the total-swap SAM conversion (`quiverSam` hides `'boxLauncher'`).
  m.part('boxLauncher', [0, 0, 0], () => {
    boxForeAndRest(m);
    painter(m);
    // `boxUnit` holds the bare 4-tube block + its 4 rounds + box-tailored collars (hidden by `quiverSix` & `quiverMicro`).
    m.part('boxUnit', [0, 0, 0], () => {
      housing(m);
      rounds(m);
      buildBoxPodAttachments(m);
    });
  });

  // Alternate pods & shared mod mounts.
  buildSixPod(m, kind);
  buildMicroPod(m);
  buildSamLauncher(m);
  buildDeckMods(m);
  buildSightMods(m);
  buildOrdMods(m);

  // Pass-based AO bake: bare Quiver gets its exact untouched shading with zero ghosting from hidden mod parts.
  bakeModAo(m.tree, quiverAoPasses(), 0.0036, 1.15);

  const model = new Model(m, kit.mats, {
    ao: false,
    glows: {
      lamp0: [0xff8b28, 3], lamp1: [0xff8b28, 3], lamp2: [0xff8b28, 3], lamp3: [0xff8b28, 3],
      oc0: [0xff8818, 2.6], oc1: [0xff8818, 2.6], oc2: [0xff8818, 2.6], oc3: [0xff8818, 2.6], oc4: [0xff8818, 2.6],
      wideLed: [0x40d8ff, 1.8],
      spotLed: [0x50ff60, 1.8],
      loiterLed: [0xffb020, 1.6],
      mirvLed: [0xff9020, 1.8],
      abLed: [0x48e0ff, 1.8],
      gravLed: [0xff7a1e, 2.6], arcLed: [0x6ef2ff, 2.2], pilotLed: [0xff8a30, 2.4], ringLed: [0xffc24a, 1.8], lineLed: [0xffc24a, 1.8],
      skimLed: [0x50ff60, 1.6], chainLed: [0xff9020, 1.8], volleyLed: [0xff4a28, 1.9], wireLed: [0x40d8ff, 1.8], radarLed: [0x50ff60, 1.8],
    },
    screens: { locks: [96, 70] },
  });

  // Muzzle sockets for barrels 0..5 (0..3 match the box at rest; `clip` realigns 0..3 when `quiverSix` or `quiverMicro` is active).
  const sixTubes = SIX_TUBES[kind];
  BOX_TUBES.forEach(([x, y], i) => model.socket(i === 0 ? 'muzzle' : `muzzle${i}`, [x, y, FACE - 0.03]));
  model.socket('muzzle4', [sixTubes[4]![0], sixTubes[4]![1], FACE - 0.03]);
  model.socket('muzzle5', [sixTubes[5]![0], sixTubes[5]![1], FACE - 0.03]);
  model.socket('muzzleSam', [0, SAM.y, SAM.face - 0.04]);
  model.socket('eject', [0, AXIS, REAR + 0.03]);

  // Hand sockets: bare grips unchanged; dedicated sockets for SAM foregrip, 6-tube rounds, micro cassette, and SAM missile.
  model.hand('gripR', [0.018, -0.052, 0.07], [0, -0.96, 0.27], [-0.3, -0.25, -0.92]);
  model.foregrip('gripL', [-0.018, BELLY - 0.07, -0.27]);
  model.foregrip('samGripL', [-0.018, BELLY - 0.07, -0.25]);
  model.hand('leverHold', [-0.034, 0.016, 0.0], [-0.5, -0.2, -0.8], [0.8, -0.3, -0.5], 'lever');
  TUBES.forEach((_, i) => model.hand(`load${i}`, [-0.012, -0.03, 0.2], [-0.2, 0.3, -0.93], [0.9, 0.2, -0.3], `round${i}`));
  sixTubes.forEach((_, i) => model.hand(`sixLoad${i}`, [-0.012, -0.028, 0.2], [-0.2, 0.3, -0.93], [0.9, 0.2, -0.3], `sixRound${i}`));
  model.grasp('microHold', [-0.062, -0.01, -0.132], [1, 0.15, 0], [0, 0, -1], 'microCassette');
  model.hand('samLoad', [-0.016, -0.036, 0.24], [-0.2, 0.3, -0.93], [0.9, 0.2, -0.3], 'samRound');
  return model;
}

/** Tubes still loaded: they empty in firing order, so tube `i` holds a round while `i` is at or past the spent ones. */
const loaded = (a: Anim, i: number) => i >= a.magSize - a.mag;

/** The second batch's payload codes on the side screen. */
const PAYLOAD = {
  quiverThermo: 'TB', quiverNapalm: 'NP', quiverArc: 'EL', quiverCryo: 'CR', quiverGravity: 'GR', quiverAcid: 'AC',
} as const;

function readout(a: Anim): void {
  const s = a.model!.screens.locks;
  if (!s) return;
  const { g, canvas, texture } = s;
  const w = canvas.width;
  const h = canvas.height;
  // The pod by what is fitted, wherever that is known (in the hands, or a dressed clone in the shop's studio). Only a clone
  // with no fit at all goes by the magazine, and a full four-tube one is the plain box.
  const mods = a.mods;
  const isSam = mods ? mods.has('quiverSam') : a.magSize === 1;
  const isMicro = !isSam && (mods ? mods.has('quiverMicro') : a.magSize > 6);
  const isSix = !isSam && !isMicro && (mods ? mods.has('quiverSix') : a.magSize === 6);
  const maxMarks = isSam ? 1 : isSix ? 6 : isMicro ? 6 : 4;
  const marks = Math.round(a.charge * maxMarks);

  g.fillStyle = '#041118';
  g.fillRect(0, 0, w, h);
  const armed = marks >= maxMarks;
  g.fillStyle = armed ? '#ffb020' : '#98efff';
  g.font = '800 22px "Courier New", monospace';
  g.textBaseline = 'top';

  // A small payload code remains readable behind the sight, even with the nose buried.
  let code = mods?.has('quiverTandem') ? 'AP' : mods?.has('quiverCluster') ? 'CL'
    : mods?.has('quiverFuse') ? 'DL' : mods?.has('quiverFlechette') ? 'FL' : 'HE';
  if (code === 'HE' && mods) for (const id in PAYLOAD) if (mods.has(id as ModId)) code = PAYLOAD[id as keyof typeof PAYLOAD];
  g.fillText(code, 67, 4);
  g.fillRect(7, 26, 82, 1);
  if (isSam) {
    g.fillText(marks > 0 ? 'LOCK' : 'SAM', 8, 4);
    g.globalAlpha = a.mag > 0 ? 1 : 0.2;
    g.beginPath();
    g.arc(w / 2, 47, 14, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#041118';
    g.beginPath();
    g.arc(w / 2, 47, 10, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = armed ? '#ffb020' : '#98efff';
    g.fillRect(45, 44, 6, 6);

    g.globalAlpha = 1;
    g.fillRect(14, 46, 14, 2);
    g.fillRect(w - 28, 46, 14, 2);
  } else if (isSix) {
    g.fillText(marks > 0 ? `LK ${marks}` : 'SEEK', 6, 4);
    for (let i = 0; i < 6; i++) {
      const x = 10 + (i % 3) * 26;
      const y = 32 + Math.floor(i / 3) * 18;
      g.globalAlpha = loaded(a, i) ? 1 : 0.2;
      g.beginPath();
      g.arc(x + 7, y + 6, 6, 0, Math.PI * 2);
      g.fill();
    }
  } else if (isMicro) {
    g.fillText(marks > 0 ? `LK ${marks}` : 'SWM', 6, 4);
    g.font = '800 24px "Courier New", monospace';
    g.fillText(String(a.mag).padStart(2, '0'), 6, 34);
    const liveGroups = Math.ceil((a.mag / Math.max(1, a.magSize)) * MICRO_GROUPS);
    for (let i = 0; i < MICRO_GROUPS; i++) {
      g.globalAlpha = i >= MICRO_GROUPS - liveGroups ? 1 : 0.2;
      g.fillRect(46 + (i % 3) * 14, 34 + Math.floor(i / 3) * 14, 10, 10);
    }
  } else {
    g.fillText(marks > 0 ? `LK ${marks}` : 'SEEK', 6, 4);
    // The four tubes as the face shows them, filled while loaded.
    for (let i = 0; i < 4; i++) {
      const x = 14 + (i % 2) * 34;
      const y = 32 + Math.floor(i / 2) * 18;
      g.globalAlpha = loaded(a, i) ? 1 : 0.2;
      g.beginPath();
      g.arc(x + 8, y + 7, 7, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.globalAlpha = 1;
  const oc = quiverOvercharge();
  if (oc > 0.001) {
    g.fillStyle = '#ff9820';
    g.fillRect(4, h - 6, Math.round((w - 8) * oc), 4);
  }
  texture.needsUpdate = true;
}

function makeClip(kind: SixKind): (a: Anim) => void {
  const sixTubes = SIX_TUBES[kind];
  const boxPush = QUIVER_PUSH.box;
  const sixPush = QUIVER_PUSH.six;
  const microPush = QUIVER_PUSH.micro[0]!;
  const samPush = QUIVER_PUSH.sam[0]!;

  return function clip(a: Anim): void {
    const P = a.parts;
    const isSix = a.mods?.has('quiverSix') === true;
    const isMicro = a.mods?.has('quiverMicro') === true;
    const isSam = a.mods?.has('quiverSam') === true;
    const isBox = !isSix && !isMicro && !isSam;

    pullTrigger(a, 0.09);

    // Keep muzzle sockets 0..3 aligned to the active launcher's front tubes (SAM uses `muzzleSam` via ModLook).
    const sockets = a.model?.sockets;
    if (sockets) {
      for (let i = 0; i < 4; i++) {
        const s = sockets[i === 0 ? 'muzzle' : `muzzle${i}`];
        if (!s) continue;
        if (isSix) {
          const t = sixTubes[i]!;
          s.position.set(t[0], t[1], FACE - 0.03);
        } else if (isMicro) {
          const c = MICRO_CELLS[i]!;
          s.position.set(c[0], AXIS + c[1], FACE - 0.03);
        } else {
          const t = BOX_TUBES[i]!;
          s.position.set(t[0], t[1], FACE - 0.03);
        }
      }
    }

    const p = a.reload;

    // Round visibility: in restingModel (`a.mods === null`), every pod's loaded rounds stay visible so studio renders cleanly.
    for (let i = 0; i < 4; i++) {
      P[`round${i}`]!.visible = isBox ? (p >= 0 ? p > boxPush[i]! - 0.14 : loaded(a, i)) : true;
    }
    for (let i = 0; i < 6; i++) {
      P[`sixRound${i}`]!.visible = isSix ? (p >= 0 ? p > sixPush[i]! - 0.12 : loaded(a, i)) : true;
    }
    const liveGroups = Math.ceil((a.mag / Math.max(1, a.magSize)) * MICRO_GROUPS);
    for (let g = 0; g < MICRO_GROUPS; g++) {
      P[`microGrp${g}`]!.visible = isMicro ? (p >= 0 ? p >= 0.40 : g >= MICRO_GROUPS - liveGroups) : true;
    }
    P.samRound!.visible = isSam ? (p >= 0 ? p >= 0.22 : a.mag > 0) : true;

    // Lock lamps on painter / SAM IFF pod.
    const marks = Math.round(a.charge * 4);
    for (let i = 0; i < 4; i++) a.glow(`lamp${i}`, i < marks ? 1 : 0.03);

    // Overcharge 5-segment amber strip: subtle warm standby at rest, progressive fill 0..1 while charging.
    const oc = quiverOvercharge();
    for (let i = 0; i < 5; i++) {
      if (oc <= 0.001) {
        a.glow(`oc${i}`, i === 0 ? 0.45 : 0.08);
      } else {
        const fill = Math.max(0, Math.min(1, oc * 5 - i));
        a.glow(`oc${i}`, 0.08 + fill * 2.2);
      }
    }
    const led = a.charge > 0 ? 1.45 : 0.72;
    a.glow('wideLed', led);
    a.glow('spotLed', led);
    a.glow('loiterLed', led);
    a.glow('mirvLed', led);
    a.glow('abLed', led);

    // Per-shot kick tailored to the active launcher (zero excessive roll/twist).
    if (a.sinceFire < 0.16) {
      const k = bump(a.sinceFire, 0, 0.16) * a.strength;
      if (isSam) {
        a.gunP.z += k * 0.026;
        a.gunR.x += k * 0.032;
      } else if (isMicro) {
        const side = ((a.shots - 1) % 2 === 0 ? 1 : -1);
        a.gunP.z += k * 0.008;
        a.gunR.x += k * 0.008;
        a.gunP.x += side * k * 0.002;
      } else if (isSix) {
        const tube = (a.shots - 1) % 6;
        const tx = sixTubes[tube]![0];
        a.gunP.x += (tx < 0 ? 1 : tx > 0 ? -1 : 0) * k * 0.004;
        a.gunR.x += k * 0.01;
      } else {
        const tube = (a.shots - 1) % 4;
        a.gunP.x += (tube % 2 === 0 ? 1 : -1) * k * 0.004;
        a.gunR.x += (tube < 2 ? 1 : 0.5) * k * 0.01;
      }
    }

    if (a.draw < 1) {
      // Heaved up onto the shoulder, the arming lever thrown on the way.
      a.gunP.x += (1 - outCubic(a.draw)) * 0.07;
      a.gunP.y -= (1 - outCubic(a.draw)) * 0.05;
      a.gunP.z -= (1 - outCubic(a.draw)) * 0.04;
      P.lever!.rotation.x -= bump(a.draw, 0.5, 1) * 0.8;
    }

    const h = a.left;
    if (p < 0) {
      if (isSam) {
        h.to('samGripL', 1);
        h.shape(HANDS.foregrip, 1);
      }
      return;
    }

    h.fingerRate = 36;

    if (isSam) {
      // SAM single-missile reload: gentle presentation, slide the big finned missile straight home at 0.62, arm lever.
      const present = hold(p, 0, 0.14, 0.80, 0.96);
      const seat = p >= samPush ? thud(seg(p, samPush, samPush + 0.10)) : 0;
      a.gunR.x -= present * 0.20 - seat * 0.025;
      a.gunP.x -= present * 0.083;
      a.gunP.y += present * 0.045;
      a.gunP.z -= present * 0.05 - seat * 0.014;

      const rise = inOut(seg(p, 0.22, 0.42));
      const push = inOut(seg(p, 0.42, samPush));
      const r = P.samRound!;
      r.position.z -= (1 - push) * 0.57;
      r.position.y -= (1 - rise) * 0.22;
      r.position.x -= (1 - rise) * 0.38;
      r.rotation.x += (1 - rise) * 0.24;
      r.rotation.y -= (1 - rise) * 0.56;

      h.to('samGripL', 1);
      h.to('samLoad', hold(p, 0.20, 0.26, samPush - 0.01, samPush + 0.04));
      h.to('leverHold', inOut(seg(p, 0.72, 0.80)));
      h.to('samGripL', inOut(seg(p, 0.84, 0.98)));
      h.shape(HANDS.cup, hold(p, 0.18, 0.24, samPush + 0.02, samPush + 0.08));
      h.shape(HANDS.foregrip, hold(p, 0.84, 0.90, 1, 1.1));
      P.lever!.rotation.x -= bump(p, 0.76, 0.86) * 1.0;
      return;
    }

    if (isMicro) {
      // Micro-missile cassette swap: unlatch, pull spent 24-cell cassette forward/down, slam fresh cassette home at 0.56.
      const present = hold(p, 0, 0.12, 0.80, 0.96);
      const seat = p >= microPush ? thud(seg(p, microPush, microPush + 0.10)) : 0;
      a.gunR.x -= present * 0.22 - seat * 0.024;
      a.gunP.x -= present * 0.09;
      a.gunP.y += present * 0.045;
      a.gunP.z -= present * 0.055 - seat * 0.012;

      const cass = P.microCassette!;
      if (p < 0.34) {
        const pull = inOut(seg(p, 0.08, 0.22));
        const drop = inQuad(seg(p, 0.22, 0.34));
        cass.position.z -= pull * 0.36;
        cass.position.y -= drop * 0.32;
        cass.position.x -= drop * 0.12;
      } else if (p < 0.40) {
        cass.visible = false;
      } else {
        const rise = inOut(seg(p, 0.40, 0.49));
        const push = inOut(seg(p, 0.49, microPush));
        cass.position.z -= (1 - push) * 0.36;
        cass.position.y -= (1 - rise) * 0.28;
        cass.position.x -= (1 - rise) * 0.12;
      }

      h.to('microHold', hold(p, 0.04, 0.10, 0.26, 0.32));
      h.to('pouchL', hold(p, 0.28, 0.34, 0.38, 0.44));
      h.to('microHold', hold(p, 0.41, 0.46, microPush + 0.02, microPush + 0.08));
      h.to('leverHold', inOut(seg(p, 0.74, 0.82)));
      h.to('gripL', inOut(seg(p, 0.86, 0.98)));
      h.shape(HANDS.cup, hold(p, 0.06, 0.12, microPush + 0.06, microPush + 0.12));
      h.shape(HANDS.foregrip, hold(p, 0.86, 0.92, 1, 1.1));
      P.lever!.rotation.x -= bump(p, 0.78, 0.88) * 1.0;
      return;
    }

    if (isSix) {
      // Six-tube pod reload: six crisp front pushes timed to `QUIVER_PUSH.six`.
      const present = hold(p, 0, 0.10, 0.84, 0.96);
      const seat = p >= 0.86 ? thud(seg(p, 0.86, 0.96)) : 0;
      a.gunR.x -= present * 0.24 - seat * 0.02;
      a.gunP.x -= present * 0.08;
      a.gunP.y += present * 0.05;
      a.gunP.z -= present * 0.06;

      for (let i = 0; i < 6; i++) {
        const at = sixPush[i]!;
        const rise = inOut(seg(p, at - 0.11, at - 0.05));
        const push = inOut(seg(p, at - 0.05, at));
        const r = P[`sixRound${i}`]!;
        r.position.z -= (1 - push) * OUT;
        r.position.y -= (1 - rise) * 0.22;
        r.position.x -= (1 - rise) * 0.14;
        r.rotation.x += (1 - rise) * 0.52;
        r.rotation.z += (1 - rise) * 0.42;
        h.to(`sixLoad${i}`, hold(p, at - 0.12, at - 0.09, at - 0.01, at + 0.02));
      }
      h.to('leverHold', inOut(seg(p, 0.81, 0.86)));
      h.to('gripL', inOut(seg(p, 0.90, 1)));
      h.shape(HANDS.cup, hold(p, 0.06, 0.10, 0.77, 0.81));
      h.shape(HANDS.foregrip, hold(p, 0.88, 0.92, 1, 1.1));
      P.lever!.rotation.x -= bump(p, 0.84, 0.94) * 1.0;
      return;
    }

    // Four pushes on the original foley cues.
    const present = hold(p, 0, 0.12, 0.82, 0.96);
    const seat = p >= 0.86 ? thud(seg(p, 0.86, 0.96)) : 0;
    a.gunR.x -= present * 0.26 - seat * 0.02;
    a.gunP.x -= present * 0.08;
    a.gunP.y += present * 0.05;
    a.gunP.z -= present * 0.06;

    for (let i = 0; i < 4; i++) {
      const at = boxPush[i]!;
      const rise = inOut(seg(p, at - 0.13, at - 0.06));
      const push = inOut(seg(p, at - 0.06, at));
      const r = P[`round${i}`]!;
      // Up from the waist, square to the mouth, then shoved home.
      r.position.z -= (1 - push) * OUT;
      r.position.y -= (1 - rise) * 0.22;
      r.position.x -= (1 - rise) * 0.14;
      r.rotation.x += (1 - rise) * 0.6;
      r.rotation.z += (1 - rise) * 0.5;
      h.to(`load${i}`, hold(p, at - 0.14, at - 0.11, at - 0.01, at + 0.02));
    }
    h.to('leverHold', inOut(seg(p, 0.8, 0.85)));
    h.to('gripL', inOut(seg(p, 0.9, 1)));
    h.shape(HANDS.cup, hold(p, 0.08, 0.12, 0.74, 0.78));
    h.shape(HANDS.foregrip, hold(p, 0.86, 0.9, 1, 1.1));
    P.lever!.rotation.x -= bump(p, 0.84, 0.95) * 1.0;
  };
}

export function quiverDef(kit: Kit, kind: SixKind = sixKind()): ViewDef {
  const sixMount = MOUNT[kind];
  const sixOrd = ORD_MOUNT_SHIFT[kind];

  return {
    id: 'quiver',
    model: buildQuiver(kit, kind),
    pos: [0.252, -0.24, -0.4],
    rot: [0.012, 0.075, 0],
    mods: {
      // Pods (`loader` slot — mutually exclusive, each uses a single `string` `hides`).
      quiverSix: {
        part: 'sixUnit',
        hides: 'boxUnit',
        alsoMoves: [
          { part: 'painter', x: sixMount.painterX, y: sixMount.painterY },
          { part: 'sightMount', x: sixMount.painterX, y: sixMount.painterY },
          { part: 'deckMount', y: sixMount.top },
          { part: 'ordMount', x: sixOrd.x, y: sixOrd.y },
          { part: 'feedMount', x: -sixOrd.x, y: sixOrd.y },
        ],
      },
      quiverMicro: {
        part: 'microUnit',
        hides: 'boxUnit',
        alsoMoves: [
          { part: 'ordMount', x: ORD_MOUNT_SHIFT.micro.x, y: ORD_MOUNT_SHIFT.micro.y },
          { part: 'feedMount', x: -ORD_MOUNT_SHIFT.micro.x, y: ORD_MOUNT_SHIFT.micro.y },
        ],
      },
      quiverSam: {
        part: 'samUnit',
        hides: 'boxLauncher',
        muzzle: 'muzzleSam',
        alsoMoves: [
          { part: 'deckMount', y: MOUNT.sam.top },
          { part: 'ordMount', x: ORD_MOUNT_SHIFT.sam.x, y: ORD_MOUNT_SHIFT.sam.y },
          { part: 'feedMount', x: -ORD_MOUNT_SHIFT.sam.x, y: ORD_MOUNT_SHIFT.sam.y },
        ],
      },
      // Warheads (`ammo` slot — flank ordnance module + pod-adapted warhead noses on rounds).
      quiverCluster: { part: 'ordCluster', also: warheadAlso('cluster') },
      quiverTandem: { part: 'ordTandem', also: warheadAlso('tandem') },
      quiverFuse: { part: 'ordFuse', also: warheadAlso('fuse') },
      quiverFlechette: { part: 'ordFlechette', also: warheadAlso('flechette') },
      // Bus (`bus` slot — top-front bus telemetry box + pod-tailored dispersion petal collar).
      quiverMirv: { part: 'mirvBus', also: ['mirvCollarBox', 'mirvCollarSix', 'mirvCollarMicro', 'mirvCollarSam'] },
      // Sights (`sight` slot — mounted inside `sightMount`, moving cleanly with painter / SAM IFF pod).
      quiverWide: { part: 'modWide', hides: 'painterLens' },
      quiverSpotter: { part: 'modSpotter' },
      // Motors (`motor` slot — rear booster shroud or mid-top flight-control hardware).
      quiverSprint: { part: 'sprintBox', also: ['sprintSix', 'sprintMicro', 'sprintSam'] },
      quiverLoiter: { part: 'modLoiter' },
      quiverTop: { part: 'modTop' },
      // Trigger (`trigger` slot — rear-top HV capacitor bank with progressive 5-segment charge strip).
      quiverOvercharge: { part: 'modOvercharge' },
      // Helix (`helix` slot — forward muzzle vortex synchronizer or proximity programmer arch).
      quiverBraid: { part: 'braidBox', also: ['braidSix', 'braidMicro', 'braidSam'] },
      quiverAirburst: { part: 'airburstBox', also: ['airburstSix', 'airburstMicro', 'airburstSam'] },
      quiverRing: { part: 'ringBox', also: ['ringSix', 'ringMicro', 'ringSam'] },
      quiverLine: { part: 'lineBox', also: ['lineSix', 'lineMicro', 'lineSam'] },
      // The second batch (quiverParts2.ts): six more warheads, two motors, two sights, a bus, a trigger, a loader and two vents.
      quiverThermo: { part: 'ordThermo', also: warheadAlso('thermo') },
      quiverNapalm: { part: 'ordNapalm', also: warheadAlso('napalm') },
      quiverArc: { part: 'ordArc', also: warheadAlso('arc') },
      quiverCryo: { part: 'ordCryo', also: warheadAlso('cryo') },
      quiverGravity: { part: 'ordGravity', also: warheadAlso('gravity') },
      quiverAcid: { part: 'ordAcid', also: warheadAlso('acid') },
      quiverSkim: { part: 'modSkim' },
      quiverRam: { part: 'ramBox', also: ['ramSix', 'ramMicro', 'ramSam'] },
      quiverWire: { part: 'modWire' },
      quiverRadar: { part: 'modRadar' },
      quiverChain: { part: 'chainBus' },
      quiverVolley: { part: 'modVolley' },
      quiverFeed: { part: 'modFeed' },
      quiverScorch: { part: 'scorchBox', also: ['scorchSix', 'scorchMicro', 'scorchSam'] },
      quiverKicker: { part: 'kickerBox', also: ['kickerSix', 'kickerMicro', 'kickerSam'] },
    },
    recoil: { back: 0.045, lift: 0.01, pitch: 0.04, yaw: 0.012, roll: 0.02, omega: 30, zeta: 0.55 },
    right: { socket: 'gripR', pose: HANDS.grip },
    left: { socket: 'gripL', pose: HANDS.foregrip },
    heatPerShot: 0.12,
    animate: makeClip(kind),
    readout,
  };
}
