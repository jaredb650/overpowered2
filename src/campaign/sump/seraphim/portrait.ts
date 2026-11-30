/**
 * Seraphim (speaker `angel`) 96×96 procedural 2D canvas portrait renderer.
 *
 * Implements `docs/notes/sump-models.md` §6.1:
 *  - Six gold-to-white feathered wings (`#ffc646` -> `#fffcf0`) in upper/middle/lower
 *    pairs (67°/113°, 10°/170°, -62°/-118°), breathing 6% over 18 frames and lifting
 *    +4° on speech syllables.
 *  - Three counter-rotating nested gold rings on a dark radius-22 disc studded with
 *    28 blinking almond eyes (12, 9, 7) that track the viewer.
 *  - ORION-0's exact inner 3-circle iris & 1.15 rad aperture arcs (in exact 16:28:39
 *    proportion — 2.3, 4.1, 5.7 px at center — drawn in gold instead of cyan).
 *  - 18-frame (2 s at 9 fps) unfold transition from cyan `orion()` to full Seraphim:
 *      frames 0–5:  cyan warms to gold
 *      frames 4–10: rings tilt out of flat & eyes open one by one
 *      frames 8–18: six wings unfold lower-pair-first from behind the disc
 *  - Tones: `smug` | `irritated` | `rattled` | `cracked` (brief ORION `#ff385c` flash).
 *
 * Pure 2D canvas code, zero external images, zero Three.js imports, headless-safe.
 */
import type { Tone } from '../../../enemies/commander/adaptations';

export type SeraphimTone = Tone;

export const SERAPHIM_PORTRAIT_SIZE = 96;
export const SERAPHIM_PORTRAIT_FPS = 9;
export const SERAPHIM_UNFOLD_FRAMES = 18;
export const SERAPHIM_UNFOLD_DURATION = SERAPHIM_UNFOLD_FRAMES / SERAPHIM_PORTRAIT_FPS; // 2.0 s

/** Canonical §6.1 palette — zero Bureau grey, zero red in the resting picture. */
export const SERAPHIM_PALETTE = {
  bg: '#0a0806',
  orionBg: '#061116',
  orionCrimsonBg: '#14060b',
  discDark: '#0d0905',
  discGlow: '#593d12',
  wingGold: '#ffc646',
  wingMid: '#ffe294',
  wingWhite: '#fffcf0',
  ringGold: '#ffcf5a',
  ringHairline: '#fff3c8',
  ringHairlineBright: '#fffcf0',
  eyeWhite: '#fffaf0',
  eyePupil: '#1a1206',
  eyeLid: '#c99732',
  ghostCircle: '#8a6a24',
  orionCyan: '#2ef2e2',
  orionDim: '#103c42',
  orionCrimson: '#ff385c',
  orionCrimsonDim: '#47101d',
} as const;

export interface SeraphimRingSpec {
  readonly rx: number;
  readonly ry: number;
  readonly tiltDeg: number;
  readonly eyeCount: number;
  readonly speedRadPerFrame: number;
}

/** Three counter-rotating nested gold rings studded with 12, 9, and 7 eyes. */
export const SERAPHIM_RINGS: readonly [SeraphimRingSpec, SeraphimRingSpec, SeraphimRingSpec] = [
  { rx: 19, ry: 19, tiltDeg: 0, eyeCount: 12, speedRadPerFrame: 0.12 },
  { rx: 16, ry: 13, tiltDeg: 24, eyeCount: 9, speedRadPerFrame: -0.18 },
  { rx: 13, ry: 9, tiltDeg: -28, eyeCount: 7, speedRadPerFrame: 0.30 },
] as const;

export const SERAPHIM_TOTAL_EYES = 28; // 12 + 9 + 7

export interface SeraphimWingPairSpec {
  readonly kind: 'lower' | 'middle' | 'upper';
  /** Mathematical angle (+Y up) in degrees for right and left wings. */
  readonly anglesDeg: readonly [number, number];
  /** Unfold frame window [startFrame, endFrame] within the 18-frame reveal. */
  readonly unfoldStart: number;
  readonly unfoldEnd: number;
  readonly featherCount: number;
}

/** Six wings in lower / middle / upper pairs (unfolds lower-pair-first). */
export const SERAPHIM_WING_PAIRS: readonly [SeraphimWingPairSpec, SeraphimWingPairSpec, SeraphimWingPairSpec] = [
  { kind: 'lower', anglesDeg: [-62, -118], unfoldStart: 8, unfoldEnd: 13, featherCount: 7 },
  { kind: 'middle', anglesDeg: [10, 170], unfoldStart: 10.5, unfoldEnd: 15.5, featherCount: 7 },
  { kind: 'upper', anglesDeg: [67, 113], unfoldStart: 13, unfoldEnd: 18, featherCount: 7 },
] as const;

/** ORION-0 concentric circle radii (exact 16 : 28 : 39 proportion). */
export const ORION_CIRCLE_RADII = [16, 28, 39] as const;
export const SERAPHIM_IRIS_RADII = [2.3, 4.1, 5.7] as const;
export const ORION_APERTURE_ARC_RAD = 1.15;
export const ORION_APERTURE_SPEED_RAD = 0.18;

export interface SeraphimPortraitOptions {
  /** Frame counter at 9 fps cadence. */
  frame: number;
  /** Whether the Seraphim (or ORION-0 during intro) is actively speaking. */
  talking: boolean;
  /** Emotional tone matching `Tone`. Default `'smug'`. */
  tone?: SeraphimTone;
  /** Unfold progress in `[0, 1]`. `0` = cyan ORION-0, `1` = full 6-winged Seraphim. Default `1`. */
  unfoldProgress?: number;
  /** Target render size in pixels (drawn in 96×96 logical coordinates scaled to `size`). Default `96`. */
  size?: number;
  /** Draw subtle CRT scanlines matching `Portrait.scan()`. Default `true`. */
  scanlines?: boolean;
  /** Optional normalized viewer gaze offset `[-1, 1]` for subtle eye tracking. */
  lookX?: number;
  lookY?: number;
}

const DEG2RAD = Math.PI / 180;
const CX = 48;
const CY = 48;
const DISC_RADIUS = 22;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function parseHex(hex: string): [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const n = Number.parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHexByte(n: number): string {
  return clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
}

export function lerpHexColor(a: string, b: string, t: number): string {
  const k = clamp(t, 0, 1);
  if (k <= 0) return a;
  if (k >= 1) return b;
  const [ar, ag, ab] = parseHex(a);
  const [br, bg, bb] = parseHex(b);
  return `#${toHexByte(lerp(ar, br, k))}${toHexByte(lerp(ag, bg, k))}${toHexByte(lerp(ab, bb, k))}`;
}

/**
 * Returns `true` during the brief ORION-0 meltdown crimson (`#ff385c`) glitch window
 * when `tone === 'cracked'`. Recovers back to gold for the rest of the cycle.
 */
export function isSeraphimCrimsonFlash(tone: SeraphimTone, frame: number): boolean {
  if (tone !== 'cracked') return false;
  const f = Math.abs(Math.floor(frame));
  return f % 15 < 3;
}

/**
 * Computes which single eye index (`0..27`) is closed on this frame.
 * Per §6.1: eyes blink out of step, one eye shut every third frame.
 */
export function getBlinkingEyeIndex(frame: number): number {
  const f = Math.abs(Math.floor(frame));
  if (f % 3 !== 0) return -1;
  return ((f / 3) * 7) % SERAPHIM_TOTAL_EYES;
}

/**
 * Computes the 18-frame wing breathing factor in `[1.0, 1.06]`.
 */
export function getWingBreathFactor(frame: number): number {
  const phase = ((frame % SERAPHIM_UNFOLD_FRAMES) / SERAPHIM_UNFOLD_FRAMES) * Math.PI * 2;
  return 1 + 0.06 * (0.5 - 0.5 * Math.cos(phase));
}

function drawWing(
  ctx: CanvasRenderingContext2D,
  angleDeg: number,
  side: 1 | -1,
  unfold: number,
  breath: number,
  foldedInFront: boolean,
  crimsonFlash: boolean,
): void {
  if (unfold <= 0.001) return;

  // In rattled mode, middle wings fold inward across the disc.
  const effectiveAngleDeg = foldedInFront
    ? (side > 0 ? 155 : 25)
    : angleDeg;
  const rootDist = foldedInFront ? 20 : 8.5;
  const baseScale = foldedInFront ? 0.72 : 1.0;

  // Fan of 7 long feathers (30 to 36 px) + shorter white covert row over the root half.
  const featherCount = 7;
  const halfFanDeg = (foldedInFront ? 14 : 18) * breath * (0.4 + 0.6 * unfold);
  const goldCol = crimsonFlash ? SERAPHIM_PALETTE.orionCrimson : SERAPHIM_PALETTE.wingGold;
  const midCol = crimsonFlash ? '#ff8fa3' : SERAPHIM_PALETTE.wingMid;
  const tipCol = SERAPHIM_PALETTE.wingWhite;

  for (let i = 0; i < featherCount; i++) {
    const u = (i - 3) / 3; // -1 .. +1 across the fan
    const fDeg = effectiveAngleDeg + u * halfFanDeg;
    const rad = fDeg * DEG2RAD;
    const dx = Math.cos(rad);
    const dy = -Math.sin(rad); // canvas +Y is down; mathematical +Y is up
    const px = -dy;
    const py = dx;

    // Feather length 30..36 px so every tip stays strictly inside 0..96.
    const rawLen = 36 - Math.abs(u + side * 0.15) * 5.2;
    const len = clamp(rawLen, 30, 36) * baseScale * (0.15 + 0.85 * unfold);

    const sx = CX + dx * rootDist;
    const sy = CY + dy * rootDist;
    const ex = clamp(sx + dx * len, 1.5, SERAPHIM_PORTRAIT_SIZE - 1.5);
    const ey = clamp(sy + dy * len, 1.5, SERAPHIM_PORTRAIT_SIZE - 1.5);

    const mx = sx + (ex - sx) * 0.56;
    const my = sy + (ey - sy) * 0.56;
    const width = (2.3 - Math.abs(u) * 0.35) * (0.5 + 0.5 * unfold);

    // Base gold-to-white feather plume.
    if (typeof ctx.createLinearGradient === 'function') {
      const grad = ctx.createLinearGradient(sx, sy, ex, ey);
      grad.addColorStop(0, goldCol);
      grad.addColorStop(0.55, midCol);
      grad.addColorStop(1, tipCol);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = goldCol;
    }

    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(clamp(mx + px * width, 1, 95), clamp(my + py * width, 1, 95));
    ctx.lineTo(ex, ey);
    ctx.lineTo(clamp(mx - px * width, 1, 95), clamp(my - py * width, 1, 95));
    ctx.closePath();
    ctx.fill();

    // Bright white tip accent so tips read crisp even on low-res 96×96 canvas.
    const tx0 = sx + (ex - sx) * 0.62;
    const ty0 = sy + (ey - sy) * 0.62;
    ctx.fillStyle = tipCol;
    ctx.beginPath();
    ctx.moveTo(tx0, ty0);
    ctx.lineTo(clamp(tx0 + (ex - tx0) * 0.45 + px * (width * 0.65), 1, 95), clamp(ty0 + (ey - ty0) * 0.45 + py * (width * 0.65), 1, 95));
    ctx.lineTo(ex, ey);
    ctx.lineTo(clamp(tx0 + (ex - tx0) * 0.45 - px * (width * 0.65), 1, 95), clamp(ty0 + (ey - ty0) * 0.45 - py * (width * 0.65), 1, 95));
    ctx.closePath();
    ctx.fill();

    // Fine central feather shaft (rachis).
    ctx.strokeStyle = midCol;
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  }

  // Shorter overlapping white coverts row over the inner half of the wing.
  const covertCount = 5;
  for (let i = 0; i < covertCount; i++) {
    const u = (i - 2) / 2;
    const fDeg = effectiveAngleDeg + u * (halfFanDeg * 0.78);
    const rad = fDeg * DEG2RAD;
    const dx = Math.cos(rad);
    const dy = -Math.sin(rad);
    const px = -dy;
    const py = dx;

    const cLen = (15 + (1 - Math.abs(u)) * 3.5) * baseScale * unfold;
    const sx = CX + dx * (rootDist + 1.5);
    const sy = CY + dy * (rootDist + 1.5);
    const ex = clamp(sx + dx * cLen, 2, 94);
    const ey = clamp(sy + dy * cLen, 2, 94);
    const mx = sx + (ex - sx) * 0.55;
    const my = sy + (ey - sy) * 0.55;
    const w = 1.75 * (0.5 + 0.5 * unfold);

    ctx.fillStyle = tipCol;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(clamp(mx + px * w, 1, 95), clamp(my + py * w, 1, 95));
    ctx.lineTo(ex, ey);
    ctx.lineTo(clamp(mx - px * w, 1, 95), clamp(my - py * w, 1, 95));
    ctx.closePath();
    ctx.fill();
  }
}

function drawAlmondEye(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tangentRad: number,
  openAmount: number,
  blinking: boolean,
  gazeX: number,
  gazeY: number,
  crimsonFlash: boolean,
): void {
  if (openAmount <= 0.02) return;

  const rx = 2.55;
  const ry = 1.35 * openAmount;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tangentRad);

  if (blinking || ry < 0.35) {
    // Shut eyelid line.
    ctx.strokeStyle = crimsonFlash ? SERAPHIM_PALETTE.orionCrimson : SERAPHIM_PALETTE.eyeLid;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-rx, 0);
    ctx.lineTo(rx, 0);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Almond sclera.
  ctx.fillStyle = SERAPHIM_PALETTE.eyeWhite;
  ctx.beginPath();
  ctx.moveTo(-rx, 0);
  if (typeof ctx.quadraticCurveTo === 'function') {
    ctx.quadraticCurveTo(0, -ry * 1.45, rx, 0);
    ctx.quadraticCurveTo(0, ry * 1.45, -rx, 0);
  } else {
    ctx.lineTo(0, -ry);
    ctx.lineTo(rx, 0);
    ctx.lineTo(0, ry);
  }
  ctx.closePath();
  ctx.fill();

  // Golden rim hairline around the almond.
  ctx.strokeStyle = crimsonFlash ? SERAPHIM_PALETTE.orionCrimson : SERAPHIM_PALETTE.ringGold;
  ctx.lineWidth = 0.55;
  ctx.stroke();

  // Dark pupil projected into eye-local coordinates so all eyes track the viewer (or turn aside when irritated).
  const cosT = Math.cos(-tangentRad);
  const sinT = Math.sin(-tangentRad);
  const localGx = clamp((gazeX * cosT - gazeY * sinT) * 0.9, -0.95, 0.95);
  const localGy = clamp((gazeX * sinT + gazeY * cosT) * 0.45, -0.35 * openAmount, 0.35 * openAmount);

  ctx.fillStyle = crimsonFlash ? '#540615' : SERAPHIM_PALETTE.eyePupil;
  ctx.beginPath();
  ctx.ellipse(localGx, localGy, 0.92, Math.min(0.92, ry * 0.85), 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Draws the Seraphim (or unfolding ORION-0 -> Seraphim) portrait onto a 2D canvas context.
 */
export function drawSeraphimPortrait(
  ctx: CanvasRenderingContext2D,
  opts: SeraphimPortraitOptions,
): void {
  const frame = Math.floor(opts.frame);
  const talking = opts.talking;
  const tone: SeraphimTone = opts.tone ?? 'smug';
  const unfoldProgress = clamp(opts.unfoldProgress ?? 1, 0, 1);
  const size = opts.size ?? SERAPHIM_PORTRAIT_SIZE;
  const scanlines = opts.scanlines ?? true;

  // Unfold frame coordinate in [0, 18].
  const unfoldFrame = unfoldProgress * SERAPHIM_UNFOLD_FRAMES;
  const warmT = smoothstep(0, 5, unfoldFrame); // frames 0..5: cyan -> gold
  const ringT = smoothstep(4, 10, unfoldFrame); // frames 4..10: rings tilt & eyes open

  const crimsonFlash = isSeraphimCrimsonFlash(tone, frame);

  // Interpolated colors across unfold & tone states.
  const bgColor = crimsonFlash
    ? SERAPHIM_PALETTE.orionCrimsonBg
    : lerpHexColor(SERAPHIM_PALETTE.orionBg, SERAPHIM_PALETTE.bg, warmT);
  const basePrimary = lerpHexColor(SERAPHIM_PALETTE.orionCyan, SERAPHIM_PALETTE.ringGold, warmT);
  const primary = crimsonFlash ? SERAPHIM_PALETTE.orionCrimson : basePrimary;
  const ghostCircleColor = crimsonFlash
    ? SERAPHIM_PALETTE.orionCrimsonDim
    : lerpHexColor(SERAPHIM_PALETTE.orionDim, SERAPHIM_PALETTE.ghostCircle, warmT);
  const hairlineColor = crimsonFlash
    ? '#ff8ea2'
    : talking
      ? SERAPHIM_PALETTE.ringHairlineBright
      : SERAPHIM_PALETTE.ringHairline;

  ctx.save();
  if (size !== SERAPHIM_PORTRAIT_SIZE) {
    const s = size / SERAPHIM_PORTRAIT_SIZE;
    ctx.scale(s, s);
  }

  // 1. Background fill + warm halo glow behind the disc.
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, SERAPHIM_PORTRAIT_SIZE, SERAPHIM_PORTRAIT_SIZE);

  if (warmT > 0.02) {
    ctx.save();
    ctx.globalAlpha = 0.42 * warmT;
    if (typeof ctx.createRadialGradient === 'function') {
      const halo = ctx.createRadialGradient(CX, CY, 6, CX, CY, 38);
      halo.addColorStop(0, crimsonFlash ? '#6e1124' : SERAPHIM_PALETTE.discGlow);
      halo.addColorStop(0.65, crimsonFlash ? '#2b0710' : '#261a08');
      halo.addColorStop(1, bgColor);
      ctx.fillStyle = halo;
    } else {
      ctx.fillStyle = crimsonFlash ? '#3d0c16' : '#261a08';
    }
    ctx.beginPath();
    ctx.arc(CX, CY, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2. Six feathered wings behind the disc (unfolding lower-pair-first in frames 8..18).
  const breath = getWingBreathFactor(frame);
  const syllableLiftDeg = talking && frame % 2 === 0 ? 4 : 0;
  const rattledFoldMiddle = tone === 'rattled' && unfoldFrame >= 14;

  for (const pair of SERAPHIM_WING_PAIRS) {
    const pairUnfold = smoothstep(pair.unfoldStart, pair.unfoldEnd, unfoldFrame);
    if (pairUnfold <= 0.001) continue;
    if (rattledFoldMiddle && pair.kind === 'middle') continue; // Drawn in front of disc below!

    const [rightDeg, leftDeg] = pair.anglesDeg;
    const upperBoost = pair.kind === 'upper' ? syllableLiftDeg : 0;
    drawWing(ctx, rightDeg + upperBoost, 1, pairUnfold, breath, false, crimsonFlash);
    drawWing(ctx, leftDeg - upperBoost, -1, pairUnfold, breath, false, crimsonFlash);
  }

  // 3. Dark central disc (radius 22) fading in as rings emerge.
  if (ringT > 0.01) {
    ctx.save();
    ctx.globalAlpha = ringT;
    ctx.fillStyle = crimsonFlash ? '#1a060b' : SERAPHIM_PALETTE.discDark;
    ctx.beginPath();
    ctx.arc(CX, CY, DISC_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 4. Three counter-rotating nested gold rings + 28 blinking almond eyes (12, 9, 7).
  if (ringT > 0.01) {
    const blinkingEye = getBlinkingEyeIndex(frame);
    // Irritated: all eyes turn sharply to one side. Otherwise track the viewer.
    const gazeX = tone === 'irritated' ? 1.0 : clamp(opts.lookX ?? 0, -1, 1);
    const gazeY = tone === 'irritated' ? -0.15 : clamp(opts.lookY ?? 0, -1, 1);

    let globalEyeIdx = 0;

    for (let rIdx = 0; rIdx < SERAPHIM_RINGS.length; rIdx++) {
      const spec = SERAPHIM_RINGS[rIdx]!;
      const curRy = lerp(spec.rx, spec.ry, ringT);
      const tiltRad = spec.tiltDeg * ringT * DEG2RAD;
      const rot = frame * spec.speedRadPerFrame;

      // Primary gold ring (1.2 px) + paler hairline inside/over it.
      ctx.save();
      ctx.translate(CX, CY);
      ctx.rotate(tiltRad);
      ctx.globalAlpha = ringT;

      ctx.strokeStyle = primary;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, spec.rx, curRy, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = hairlineColor;
      ctx.globalAlpha = ringT * (talking ? 0.92 : 0.55);
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.ellipse(0, 0, Math.max(1, spec.rx - 0.8), Math.max(1, curRy - 0.8), 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Eyes studded around the ring, riding with its rotation and opening sequentially.
      const cosTilt = Math.cos(tiltRad);
      const sinTilt = Math.sin(tiltRad);

      for (let e = 0; e < spec.eyeCount; e++) {
        const theta = rot + (e / spec.eyeCount) * Math.PI * 2;
        const exLocal = Math.cos(theta) * spec.rx;
        const eyLocal = Math.sin(theta) * curRy;
        const ex = CX + exLocal * cosTilt - eyLocal * sinTilt;
        const ey = CY + exLocal * sinTilt + eyLocal * cosTilt;

        // Tangent vector along rotated ellipse.
        const txLocal = -Math.sin(theta) * spec.rx;
        const tyLocal = Math.cos(theta) * curRy;
        const tx = txLocal * cosTilt - tyLocal * sinTilt;
        const ty = txLocal * sinTilt + tyLocal * cosTilt;
        const tangentRad = Math.atan2(ty, tx);

        // Sequential open during frames 4..10.
        const eyeThreshold = globalEyeIdx / SERAPHIM_TOTAL_EYES;
        const eyeOpen = clamp((ringT - eyeThreshold * 0.72) / 0.28, 0, 1);

        // Subtle viewer tracking: blend slight center pull with viewer gaze offset.
        const lookVecX = tone === 'irritated' ? gazeX : gazeX * 0.7 + ((CX - ex) / 30) * 0.2;
        const lookVecY = tone === 'irritated' ? gazeY : gazeY * 0.7 + ((CY - ey) / 30) * 0.2;

        drawAlmondEye(
          ctx,
          ex,
          ey,
          tangentRad,
          eyeOpen,
          globalEyeIdx === blinkingEye,
          lookVecX,
          lookVecY,
          crimsonFlash,
        );

        globalEyeIdx++;
      }
    }
  }

  // 5. ORION-0's exact inner 3-circle iris & 1.15 rad aperture arcs (in 16:28:39 ratio!).
  //    Shrinks smoothly from ORION's full 16/28/39 px to Seraphim's central 2.3/4.1/5.7 px.
  const r0 = lerp(ORION_CIRCLE_RADII[0], SERAPHIM_IRIS_RADII[0], ringT);
  const r1 = lerp(ORION_CIRCLE_RADII[1], SERAPHIM_IRIS_RADII[1], ringT);
  const r2 = lerp(ORION_CIRCLE_RADII[2], SERAPHIM_IRIS_RADII[2], ringT);
  const irisScale = r1 / ORION_CIRCLE_RADII[1]; // 1.0 at ORION -> ~0.1464 at Seraphim

  // Three thin ghost circles in exact 16:28:39 proportion.
  ctx.strokeStyle = ghostCircleColor;
  ctx.lineWidth = lerp(1.4, 0.7, ringT);
  for (const r of [r0, r1, r2]) {
    ctx.beginPath();
    ctx.arc(CX, CY, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Three rotating segmented aperture arcs of 1.15 rad on the middle circle at ORION's 0.18 rad/frame.
  const a0 = frame * (crimsonFlash ? ORION_APERTURE_SPEED_RAD * 2 : ORION_APERTURE_SPEED_RAD);
  ctx.strokeStyle = primary;
  ctx.lineWidth = lerp(3.0, 1.05, ringT);
  for (let i = 0; i < 3; i++) {
    const startAngle = a0 + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.arc(CX, CY, r1, startAngle, startAngle + ORION_APERTURE_ARC_RAD);
    ctx.stroke();
  }

  // Inner voice-modulated pulsing core iris (matches `orion()`).
  const pulseBase = talking ? 10 + ((frame * 3) % 7) : 9;
  const pulseR = pulseBase * irisScale;
  ctx.strokeStyle = primary;
  ctx.lineWidth = lerp(2.0, 0.75, ringT);
  ctx.beginPath();
  ctx.arc(CX, CY, pulseR, 0, Math.PI * 2);
  ctx.stroke();

  const coreR = (talking ? 5.5 : 4.0) * irisScale;
  ctx.fillStyle = primary;
  ctx.beginPath();
  ctx.ellipse(CX, CY, coreR, coreR, 0, 0, Math.PI * 2);
  ctx.fill();

  const specR = Math.max(0.75, 2.2 * irisScale);
  ctx.fillStyle = SERAPHIM_PALETTE.wingWhite;
  ctx.beginPath();
  ctx.ellipse(CX, CY, specR, specR, 0, 0, Math.PI * 2);
  ctx.fill();

  // ORION-0 bottom speech waveform ticks (only visible early in unfold, fading out as Seraphim emerges).
  const waveAlpha = 1 - smoothstep(0, 6, unfoldFrame);
  if (waveAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = waveAlpha;
    ctx.fillStyle = primary;
    for (let i = 0; i < 12; i++) {
      const h = talking ? 2 + ((frame * 5 + i * 7) % 9) : 2;
      ctx.fillRect(12 + i * 6, 88 - h, 3, h);
    }
    ctx.restore();
  }

  // 6. Rattled tone: middle pair folds forward across the dark disc.
  if (rattledFoldMiddle) {
    const midPair = SERAPHIM_WING_PAIRS[1];
    const pairUnfold = smoothstep(midPair.unfoldStart, midPair.unfoldEnd, unfoldFrame);
    drawWing(ctx, midPair.anglesDeg[0], 1, pairUnfold, breath, true, crimsonFlash);
    drawWing(ctx, midPair.anglesDeg[1], -1, pairUnfold, breath, true, crimsonFlash);
  }

  // 7. Subtle scanlines matching `src/ui/commander/portrait.ts`.
  if (scanlines) {
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#000000';
    for (let y = 0; y < SERAPHIM_PORTRAIT_SIZE; y += 2) {
      ctx.fillRect(0, y, SERAPHIM_PORTRAIT_SIZE, 1);
    }
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}

/**
 * Stateful 9 fps Seraphim portrait canvas driver (with optional 18-frame unfold playback).
 * Safe in headless environments when `document` is absent or a mock canvas/context is supplied.
 */
export class SeraphimPortraitRenderer {
  readonly el: HTMLCanvasElement | null;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly size: number;
  private readonly scanlines: boolean;
  private clock = 0;
  private frame = 0;
  private tone: SeraphimTone = 'smug';
  private unfoldProgress = 1;
  private unfolding = false;

  constructor(opts?: {
    className?: string;
    size?: number;
    scanlines?: boolean;
    initialUnfoldProgress?: number;
    canvas?: HTMLCanvasElement | null;
    ctx?: CanvasRenderingContext2D | null;
  }) {
    this.size = opts?.size ?? SERAPHIM_PORTRAIT_SIZE;
    this.scanlines = opts?.scanlines ?? true;
    this.unfoldProgress = clamp(opts?.initialUnfoldProgress ?? 1, 0, 1);

    if (opts?.ctx) {
      this.el = opts.canvas ?? null;
      this.ctx = opts.ctx;
    } else if (opts?.canvas) {
      this.el = opts.canvas;
      this.ctx = opts.canvas.getContext('2d');
    } else if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      if (opts?.className) canvas.className = opts.className;
      canvas.width = this.size;
      canvas.height = this.size;
      this.el = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
    } else {
      this.el = null;
      this.ctx = null;
    }
  }

  get currentFrame(): number {
    return this.frame;
  }

  get currentTone(): SeraphimTone {
    return this.tone;
  }

  get currentUnfoldProgress(): number {
    return this.unfoldProgress;
  }

  get isUnfolding(): boolean {
    return this.unfolding;
  }

  setTone(tone: SeraphimTone): void {
    this.tone = tone;
    this.render(false);
  }

  setUnfoldProgress(progress: number): void {
    this.unfoldProgress = clamp(progress, 0, 1);
    this.unfolding = false;
    this.render(false);
  }

  /** Begins the 18-frame (2.0 s) cyan ORION-0 -> 6-winged golden Seraphim unfold. */
  startUnfold(): void {
    this.unfoldProgress = 0;
    this.unfolding = true;
    this.clock = 0;
    this.render(true);
  }

  /** Advances the 9 fps portrait clock and redraws when a new frame ticks. */
  update(dt: number, talking: boolean): boolean {
    if (!Number.isFinite(dt) || dt <= 0) return false;
    this.clock += dt;
    const step = 1 / SERAPHIM_PORTRAIT_FPS;
    if (this.clock < step) return false;

    const framesAdvanced = Math.floor(this.clock / step);
    this.clock -= framesAdvanced * step;
    this.frame += framesAdvanced;

    if (this.unfolding) {
      this.unfoldProgress = clamp(
        this.unfoldProgress + framesAdvanced / SERAPHIM_UNFOLD_FRAMES,
        0,
        1,
      );
      if (this.unfoldProgress >= 1) {
        this.unfolding = false;
      }
    }

    this.render(talking);
    return true;
  }

  render(talking: boolean): void {
    if (!this.ctx) return;
    drawSeraphimPortrait(this.ctx, {
      frame: this.frame,
      talking,
      tone: this.tone,
      unfoldProgress: this.unfoldProgress,
      size: this.size,
      scanlines: this.scanlines,
    });
  }
}
