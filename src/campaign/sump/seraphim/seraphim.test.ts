import { describe, expect, it, vi } from 'vitest';
import { SUMP_CALLS, SUMP_SIGNALS, SUMP_SPEAKERS, SUMP_VOICES } from '../ids';
import {
  BRINE_CITY_COUNT,
  BRINE_WORLD_SEED,
  Brine48Hologram,
  HOLOGRAM_INSET_HEIGHT,
  HOLOGRAM_INSET_WIDTH,
  HOLOGRAM_PALETTE,
  HOLOGRAM_WALL_HEIGHT,
  HOLOGRAM_WALL_RADIUS,
  HOLOGRAM_WALL_WIDTH,
  HOLOGRAM_WALL_Y_MAX,
  HOLOGRAM_WALL_Y_MIN,
  formatCityCounter,
  generateBrine48Cities,
  generateBrineWorld,
} from './hologram48';
import {
  ORION_CIRCLE_RADII,
  SERAPHIM_IRIS_RADII,
  SERAPHIM_PALETTE,
  SERAPHIM_PORTRAIT_FPS,
  SERAPHIM_PORTRAIT_SIZE,
  SERAPHIM_RINGS,
  SERAPHIM_TOTAL_EYES,
  SERAPHIM_UNFOLD_DURATION,
  SERAPHIM_UNFOLD_FRAMES,
  SeraphimPortraitRenderer,
  drawSeraphimPortrait,
  getBlinkingEyeIndex,
  getWingBreathFactor,
  isSeraphimCrimsonFlash,
  type SeraphimTone,
} from './portrait';
import {
  SumpVisorController,
  VISOR_PALETTE,
  mapBureauLabelToSeraphimTruth,
} from './visorHijack';

interface RecordedPoint {
  x: number;
  y: number;
}

interface RecordedArc {
  x: number;
  y: number;
  r: number;
  start: number;
  end: number;
  stroke: string;
  fill: string;
}

interface RecordedEllipse {
  x: number;
  y: number;
  rx: number;
  ry: number;
  fill: string;
  stroke: string;
}

interface Mock2DRecorder {
  ctx: CanvasRenderingContext2D;
  points: RecordedPoint[];
  arcs: RecordedArc[];
  ellipses: RecordedEllipse[];
  colorsUsed: Set<string>;
  textsDrawn: string[];
  fillCount: number;
  strokeCount: number;
}

/**
 * Minimal affine-tracking mock `CanvasRenderingContext2D` for headless Vitest verification.
 * Tracks transformed canvas coordinates so tests can assert strict frame bounds.
 */
function createMock2DContext(): Mock2DRecorder {
  type Mat = [number, number, number, number, number, number]; // [a, b, c, d, e, f]
  let mat: Mat = [1, 0, 0, 1, 0, 0];
  const stack: { mat: Mat; alpha: number }[] = [];

  const points: RecordedPoint[] = [];
  const arcs: RecordedArc[] = [];
  const ellipses: RecordedEllipse[] = [];
  const colorsUsed = new Set<string>();
  const textsDrawn: string[] = [];

  let fillStyle: string | object = '#000000';
  let strokeStyle: string | object = '#000000';
  let globalAlpha = 1;
  let lineWidth = 1;
  let font = '10px monospace';
  let fillCount = 0;
  let strokeCount = 0;

  const transformPt = (x: number, y: number): RecordedPoint => ({
    x: mat[0] * x + mat[2] * y + mat[4],
    y: mat[1] * x + mat[3] * y + mat[5],
  });

  const recordStyle = (style: string | object) => {
    if (typeof style === 'string') colorsUsed.add(style.toLowerCase());
  };

  const mock = {
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(v: string | object) {
      fillStyle = v;
      recordStyle(v);
    },
    get strokeStyle() {
      return strokeStyle;
    },
    set strokeStyle(v: string | object) {
      strokeStyle = v;
      recordStyle(v);
    },
    get globalAlpha() {
      return globalAlpha;
    },
    set globalAlpha(v: number) {
      globalAlpha = v;
    },
    get lineWidth() {
      return lineWidth;
    },
    set lineWidth(v: number) {
      lineWidth = v;
    },
    get font() {
      return font;
    },
    set font(v: string) {
      font = v;
    },
    save() {
      stack.push({ mat: [...mat] as Mat, alpha: globalAlpha });
    },
    restore() {
      const top = stack.pop();
      if (top) {
        mat = top.mat;
        globalAlpha = top.alpha;
      }
    },
    translate(tx: number, ty: number) {
      mat = [
        mat[0],
        mat[1],
        mat[2],
        mat[3],
        mat[0] * tx + mat[2] * ty + mat[4],
        mat[1] * tx + mat[3] * ty + mat[5],
      ];
    },
    rotate(rad: number) {
      const c = Math.cos(rad);
      const s = Math.sin(rad);
      const [a, b, c0, d, e, f] = mat;
      mat = [a * c + c0 * s, b * c + d * s, -a * s + c0 * c, -b * s + d * c, e, f];
    },
    scale(sx: number, sy: number) {
      mat = [mat[0] * sx, mat[1] * sx, mat[2] * sy, mat[3] * sy, mat[4], mat[5]];
    },
    clearRect(_x: number, _y: number, _w: number, _h: number) {},
    fillRect(x: number, y: number, w: number, h: number) {
      recordStyle(fillStyle);
      points.push(transformPt(x, y), transformPt(x + w, y + h));
      fillCount++;
    },
    strokeRect(x: number, y: number, w: number, h: number) {
      recordStyle(strokeStyle);
      points.push(transformPt(x, y), transformPt(x + w, y + h));
      strokeCount++;
    },
    beginPath() {},
    closePath() {},
    moveTo(x: number, y: number) {
      points.push(transformPt(x, y));
    },
    lineTo(x: number, y: number) {
      points.push(transformPt(x, y));
    },
    quadraticCurveTo(cpx: number, cpy: number, x: number, y: number) {
      points.push(transformPt(cpx, cpy), transformPt(x, y));
    },
    arc(x: number, y: number, r: number, start: number, end: number) {
      const p = transformPt(x, y);
      points.push(p);
      arcs.push({
        x: p.x,
        y: p.y,
        r,
        start,
        end,
        stroke: typeof strokeStyle === 'string' ? strokeStyle.toLowerCase() : '',
        fill: typeof fillStyle === 'string' ? fillStyle.toLowerCase() : '',
      });
    },
    ellipse(x: number, y: number, rx: number, ry: number) {
      const p = transformPt(x, y);
      points.push(p);
      ellipses.push({
        x: p.x,
        y: p.y,
        rx,
        ry,
        fill: typeof fillStyle === 'string' ? fillStyle.toLowerCase() : '',
        stroke: typeof strokeStyle === 'string' ? strokeStyle.toLowerCase() : '',
      });
    },
    fill() {
      recordStyle(fillStyle);
      fillCount++;
    },
    stroke() {
      recordStyle(strokeStyle);
      strokeCount++;
    },
    fillText(text: string, x: number, y: number) {
      textsDrawn.push(text);
      points.push(transformPt(x, y));
    },
    createLinearGradient() {
      return {
        addColorStop(_offset: number, color: string) {
          colorsUsed.add(color.toLowerCase());
        },
      };
    },
    createRadialGradient() {
      return {
        addColorStop(_offset: number, color: string) {
          colorsUsed.add(color.toLowerCase());
        },
      };
    },
  };

  return {
    ctx: mock as unknown as CanvasRenderingContext2D,
    points,
    arcs,
    ellipses,
    colorsUsed,
    textsDrawn,
    get fillCount() {
      return fillCount;
    },
    get strokeCount() {
      return strokeCount;
    },
  };
}

describe('Brine48Hologram — 48-city Brine map & 12 s cascade', () => {
  it('deterministically generates 48 unique coastal cities with Tallow ringed first', () => {
    const runA = generateBrine48Cities(BRINE_WORLD_SEED);
    const runB = generateBrine48Cities(BRINE_WORLD_SEED);

    expect(runA).toHaveLength(BRINE_CITY_COUNT);
    expect(runA).toEqual(runB);

    // Tallow is always first (index 0, activationOrder 0, t = 2.0 s).
    const tallow = runA[0]!;
    expect(tallow.isTallow).toBe(true);
    expect(tallow.label).toBe('TALLOW · BASIN 4');
    expect(tallow.id).toBe('BRN-01');
    expect(tallow.batchStencil).toBe('7712-001');
    expect(tallow.activationOrder).toBe(0);
    expect(tallow.activationTime).toBe(2.0);
    expect(tallow.distanceFromTallow).toBe(0);

    // Verify canonical lore names & BRN-01..48 stencils exist, and zero real-world names sneak in.
    const names = new Set(runA.map((c) => c.name));
    expect(names.has('HOLDFAST')).toBe(true);
    expect(names.has('BRINE-PORT')).toBe(true);
    expect(names.has('ASHFALL')).toBe(true);
    expect(names.has('SILT-GATE')).toBe(true);

    const ids = new Set(runA.map((c) => c.id));
    expect(ids.size).toBe(48);
    expect(ids.has('BRN-01')).toBe(true);
    expect(ids.has('BRN-48')).toBe(true);

    // Every single city must have a strictly unique (u, v) position.
    const coordKeys = new Set(runA.map((c) => `${c.u.toFixed(6)},${c.v.toFixed(6)}`));
    expect(coordKeys.size).toBe(48);

    // Nearest-first ordering & strictly increasing activation times accelerating toward the end.
    for (let i = 1; i < runA.length; i++) {
      expect(runA[i]!.isTallow).toBe(false);
      expect(runA[i]!.distanceFromTallow).toBeGreaterThanOrEqual(runA[i - 1]!.distanceFromTallow);
      expect(runA[i]!.activationTime).toBeGreaterThan(runA[i - 1]!.activationTime);
    }
    const earlyGap = runA[1]!.activationTime - runA[0]!.activationTime;
    const lateGap = runA[47]!.activationTime - runA[46]!.activationTime;
    expect(earlyGap).toBeGreaterThan(lateGap * 3);
    expect(runA[47]!.activationTime).toBeCloseTo(8.0, 5);

    // World generates seeded salt-sea coastlines.
    const world = generateBrineWorld(BRINE_WORLD_SEED);
    expect(world.coastSegments.length).toBeGreaterThan(100);
  });

  it('progresses cleanly across the 12-second cascade from coastlines to 48 / 48 and 1 Hz unison pulse', () => {
    const holo = new Brine48Hologram();
    expect(holo.phase).toBe('idle');
    expect(holo.litCount).toBe(0);
    expect(holo.counterText).toBe('00 / 48');

    holo.start();
    expect(holo.phase).toBe('coastlines');
    expect(holo.litCount).toBe(0);

    // 0–2 s: gold coastlines alone.
    holo.update(1.5);
    expect(holo.phase).toBe('coastlines');
    expect(holo.litCount).toBe(0);
    expect(holo.counterText).toBe('00 / 48');

    // t = 2.05 s: Tallow ignites first with visible 7712-001 stencil.
    holo.update(0.55);
    expect(holo.phase).toBe('cascading');
    expect(holo.litCount).toBe(1);
    expect(holo.counterText).toBe('01 / 48');
    const tallow = holo.cities[0]!;
    expect(holo.getCityStencilAlpha(tallow)).toBeGreaterThan(0.9);

    // Mid-cascade (t = 5.0 s): Tallow stencil has faded after 1 s, partial cascade lit.
    holo.update(2.95);
    expect(holo.phase).toBe('cascading');
    expect(holo.getCityStencilAlpha(tallow)).toBe(0);
    expect(holo.litCount).toBeGreaterThan(1);
    expect(holo.litCount).toBeLessThan(48);

    // t = 8.0 s: all 48 cities lit and counter hits 48 / 48.
    holo.update(3.0);
    expect(holo.phase).toBe('pulsing');
    expect(holo.litCount).toBe(48);
    expect(holo.counterText).toBe('48 / 48');
    expect(formatCityCounter(48)).toBe('48 / 48');

    // Verify 1 Hz unison pulse between t = 8.25 s (peak = 1) and t = 8.75 s (trough = 0).
    holo.update(0.25);
    expect(holo.unisonPulse).toBeCloseTo(1.0, 2);
    holo.update(0.5);
    expect(holo.unisonPulse).toBeCloseTo(0.0, 2);

    // t = 12.0 s: sequenceComplete becomes true while 48 / 48 pulsing persists.
    holo.update(3.25);
    expect(holo.sequenceComplete).toBe(true);
    expect(holo.litCount).toBe(48);
    expect(holo.phase).toBe('pulsing');
  });

  it('draws Kettle wall (4096×512) and visor inset (512×256) with gold coastlines, twin goggle-red lenses, and zero Bureau grey', () => {
    const wallRec = createMock2DContext();
    const insetRec = createMock2DContext();
    const holo = new Brine48Hologram({
      wallCtx: wallRec.ctx,
      insetCtx: insetRec.ctx,
    });

    expect(HOLOGRAM_WALL_WIDTH).toBe(4096);
    expect(HOLOGRAM_WALL_HEIGHT).toBe(512);
    expect(HOLOGRAM_WALL_RADIUS).toBe(35);
    expect(HOLOGRAM_WALL_Y_MIN).toBe(4);
    expect(HOLOGRAM_WALL_Y_MAX).toBe(26);
    expect(HOLOGRAM_INSET_WIDTH).toBe(512);
    expect(HOLOGRAM_INSET_HEIGHT).toBe(256);

    holo.start();
    holo.update(8.2); // All 48 cities lit.

    // Both canvases drew Seraphim gold coastlines/grid and goggle-red #ff2a22 cities.
    expect(insetRec.colorsUsed.has(HOLOGRAM_PALETTE.gold)).toBe(true);
    expect(insetRec.colorsUsed.has(HOLOGRAM_PALETTE.goggleRed)).toBe(true);
    expect(wallRec.colorsUsed.has(HOLOGRAM_PALETTE.gold)).toBe(true);
    expect(wallRec.colorsUsed.has(HOLOGRAM_PALETTE.goggleRed)).toBe(true);

    // Zero Bureau grey anywhere on the hologram.
    expect(insetRec.colorsUsed.has('#4a4e55')).toBe(false);
    expect(insetRec.colorsUsed.has('#8f98a2')).toBe(false);
    expect(wallRec.colorsUsed.has('#4a4e55')).toBe(false);

    // Twin side-by-side goggle lenses: each of the 48 cities draws 2 red lens ellipses + 1 halo ellipse.
    const redInsetEllipses = insetRec.ellipses.filter((e) => e.fill === HOLOGRAM_PALETTE.goggleRed);
    expect(redInsetEllipses.length).toBeGreaterThanOrEqual(48 * 3);

    // Counter text and Tallow stencil drawn on both.
    expect(insetRec.textsDrawn.some((t) => t.includes('48 / 48'))).toBe(true);
    expect(insetRec.textsDrawn.some((t) => t.includes('TALLOW · BASIN 4'))).toBe(true);
    expect(wallRec.textsDrawn.some((t) => t.includes('48 / 48'))).toBe(true);

    // Cylinder mesh helper builds cleanly at r = 35 m, y = +4..+26 m.
    const mesh = holo.createWallMesh();
    expect(mesh.position.y).toBe(15);
    holo.dispose();
  });
});

describe('Seraphim 6-Wing 96×96 Portrait Renderer', () => {
  it('stays strictly within 96×96 frame bounds across the full 18-frame unfold and breathing cycle', () => {
    expect(SERAPHIM_PORTRAIT_SIZE).toBe(96);
    expect(SERAPHIM_PORTRAIT_FPS).toBe(9);
    expect(SERAPHIM_UNFOLD_FRAMES).toBe(18);
    expect(SERAPHIM_UNFOLD_DURATION).toBe(2);
    expect(SERAPHIM_RINGS.reduce((sum, r) => sum + r.eyeCount, 0)).toBe(SERAPHIM_TOTAL_EYES);

    const tones: SeraphimTone[] = ['smug', 'irritated', 'rattled', 'cracked'];
    for (const tone of tones) {
      for (let f = 0; f <= SERAPHIM_UNFOLD_FRAMES; f++) {
        const rec = createMock2DContext();
        drawSeraphimPortrait(rec.ctx, {
          frame: f,
          talking: f % 2 === 0,
          tone,
          unfoldProgress: f / SERAPHIM_UNFOLD_FRAMES,
        });

        expect(rec.points.length).toBeGreaterThan(20);
        for (const pt of rec.points) {
          expect(Number.isFinite(pt.x)).toBe(true);
          expect(Number.isFinite(pt.y)).toBe(true);
          expect(pt.x).toBeGreaterThanOrEqual(-0.5);
          expect(pt.x).toBeLessThanOrEqual(SERAPHIM_PORTRAIT_SIZE + 0.5);
          expect(pt.y).toBeGreaterThanOrEqual(-0.5);
          expect(pt.y).toBeLessThanOrEqual(SERAPHIM_PORTRAIT_SIZE + 0.5);
        }
      }
    }

    // Breathing oscillates smoothly by 6% over 18 frames.
    expect(getWingBreathFactor(0)).toBeCloseTo(1.0, 5);
    expect(getWingBreathFactor(9)).toBeCloseTo(1.06, 5);
    expect(getWingBreathFactor(18)).toBeCloseTo(1.0, 5);

    // One eye blinks every third frame.
    expect(getBlinkingEyeIndex(0)).toBeGreaterThanOrEqual(0);
    expect(getBlinkingEyeIndex(1)).toBe(-1);
    expect(getBlinkingEyeIndex(2)).toBe(-1);
    expect(getBlinkingEyeIndex(3)).toBeGreaterThanOrEqual(0);
    expect(getBlinkingEyeIndex(3)).not.toBe(getBlinkingEyeIndex(0));
  });

  it('starts as cyan ORION-0 at unfold 0, unfolds into gold Seraphim with central ORION iris at unfold 1, and flashes crimson only when cracked', () => {
    // Frame 0 (unfoldProgress = 0): cyan ORION-0 with exact 16 / 28 / 39 circle radii.
    const orionRec = createMock2DContext();
    drawSeraphimPortrait(orionRec.ctx, {
      frame: 0,
      talking: true,
      tone: 'smug',
      unfoldProgress: 0,
    });
    expect(orionRec.colorsUsed.has(SERAPHIM_PALETTE.orionCyan)).toBe(true);
    const orionRadii = orionRec.arcs.map((a) => Math.round(a.r));
    for (const r of ORION_CIRCLE_RADII) {
      expect(orionRadii).toContain(r);
    }

    // Frame 18 (unfoldProgress = 1, resting smug): gold-to-white wings, gold rings, central 2.3/4.1/5.7 ORION iris, ZERO red.
    const seraphRec = createMock2DContext();
    drawSeraphimPortrait(seraphRec.ctx, {
      frame: 18,
      talking: false,
      tone: 'smug',
      unfoldProgress: 1,
    });
    expect(seraphRec.colorsUsed.has(SERAPHIM_PALETTE.wingGold)).toBe(true);
    expect(seraphRec.colorsUsed.has(SERAPHIM_PALETTE.wingWhite)).toBe(true);
    expect(seraphRec.colorsUsed.has(SERAPHIM_PALETTE.ringGold)).toBe(true);
    expect(seraphRec.colorsUsed.has(SERAPHIM_PALETTE.orionCrimson)).toBe(false);
    expect(seraphRec.colorsUsed.has('#ff2a22')).toBe(false);

    // Verify exact central ORION-0 3-circle radii (2.3, 4.1, 5.7) appear at (48, 48).
    for (const targetR of SERAPHIM_IRIS_RADII) {
      expect(seraphRec.arcs.some((a) => Math.abs(a.r - targetR) < 0.05 && Math.abs(a.x - 48) < 0.1)).toBe(true);
    }

    // Cracked tone briefly flashes ORION meltdown crimson #ff385c then recovers to gold.
    expect(isSeraphimCrimsonFlash('smug', 0)).toBe(false);
    expect(isSeraphimCrimsonFlash('cracked', 1)).toBe(true);
    expect(isSeraphimCrimsonFlash('cracked', 6)).toBe(false);

    const crackedFlashRec = createMock2DContext();
    drawSeraphimPortrait(crackedFlashRec.ctx, {
      frame: 1,
      talking: true,
      tone: 'cracked',
      unfoldProgress: 1,
    });
    expect(crackedFlashRec.colorsUsed.has(SERAPHIM_PALETTE.orionCrimson)).toBe(true);

    const crackedRecoveredRec = createMock2DContext();
    drawSeraphimPortrait(crackedRecoveredRec.ctx, {
      frame: 6,
      talking: true,
      tone: 'cracked',
      unfoldProgress: 1,
    });
    expect(crackedRecoveredRec.colorsUsed.has(SERAPHIM_PALETTE.orionCrimson)).toBe(false);
    expect(crackedRecoveredRec.colorsUsed.has(SERAPHIM_PALETTE.ringGold)).toBe(true);
  });

  it('SeraphimPortraitRenderer drives the 18-frame unfold at 9 fps cadence over 2 seconds', () => {
    const rec = createMock2DContext();
    const renderer = new SeraphimPortraitRenderer({
      ctx: rec.ctx,
      initialUnfoldProgress: 0,
    });

    renderer.startUnfold();
    expect(renderer.isUnfolding).toBe(true);
    expect(renderer.currentUnfoldProgress).toBe(0);

    // Halfway (~1.0 s = 9 frames).
    for (let i = 0; i < 9; i++) {
      renderer.update(1 / SERAPHIM_PORTRAIT_FPS + 0.0001, true);
    }
    expect(renderer.currentUnfoldProgress).toBeCloseTo(0.5, 2);
    expect(renderer.isUnfolding).toBe(true);

    // Complete remaining 9 frames (~2.0 s total).
    for (let i = 0; i < 9; i++) {
      renderer.update(1 / SERAPHIM_PORTRAIT_FPS + 0.0001, true);
    }
    expect(renderer.currentUnfoldProgress).toBe(1);
    expect(renderer.isUnfolding).toBe(false);
    expect(renderer.currentFrame).toBe(18);
  });
});

describe('SumpVisorController — Phase 2 Tag-Peel & Section 19 Hijack State Machine', () => {
  it('maps Bureau labels to raw golden Seraphim truth tags during Phase 2 tag-peel and decays cleanly', () => {
    const visor = new SumpVisorController({ persistSeededFlag: false });

    // Resting state: normal Bureau labels, no gold scanline.
    const resting = visor.resolveTargetLabel('HOSTILE BIOMASS');
    expect(resting.peeled).toBe(false);
    expect(resting.label).toBe('HOSTILE BIOMASS');
    expect(resting.color).toBe(VISOR_PALETTE.bureauRed);
    expect(visor.goldScanlineAlpha).toBe(0);

    // Level 1 tag-peel: subtle gold scanline flicker + truth tags.
    visor.triggerTagPeel(1);
    expect(visor.tagPeelLevel).toBe(1);
    expect(visor.tagPeelActive).toBe(true);
    const level1Scan = visor.goldScanlineAlpha;
    expect(level1Scan).toBeGreaterThan(0);

    const huskTag = visor.resolveTargetLabel('HOSTILE BIOMASS');
    expect(huskTag.peeled).toBe(true);
    expect(huskTag.label).toBe('HOLDFAST CIVILIAN');
    expect(huskTag.color).toBe(VISOR_PALETTE.seraphimGold);

    const cloneTagA = visor.resolveTargetLabel('DEFECTIVE UNIT', 0);
    const cloneTagB = visor.resolveTargetLabel('DEFECTIVE UNIT', 1);
    expect(cloneTagA.label).toBe('CLONE 7712-419');
    expect(cloneTagB.label).toBe('BATCH 7712-388');
    expect(mapBureauLabelToSeraphimTruth('DEFECTIVE PRINT')).toBe('BATCH 7712-388');

    // Level 2 intensifies scanlines.
    visor.triggerTagPeel(2);
    expect(visor.tagPeelLevel).toBe(2);
    expect(visor.goldScanlineAlpha).toBeGreaterThan(level1Scan);

    // Decays back to Bureau labels after pulse duration expires.
    visor.update(5.0);
    expect(visor.tagPeelLevel).toBe(0);
    expect(visor.tagPeelActive).toBe(false);
    expect(visor.goldScanlineAlpha).toBe(0);
    expect(visor.resolveTargetLabel('HOSTILE BIOMASS').peeled).toBe(false);
  });

  it('executes the full Section 19 state machine and ends cleanly with seraphimSeeded: true and uncompliant: false', () => {
    const onFreezeHusks = vi.fn();
    const stateHistory: string[] = [];
    const speakerHistory: Array<{ speaker: string; voice: string }> = [];
    const signals: string[] = [];
    const onReclaim = vi.fn();

    const visor = new SumpVisorController({
      persistSeededFlag: false,
      callbacks: {
        onFreezeHusks,
        onStateChange: (next) => stateHistory.push(next),
        onSpeakerChange: (speaker, voice) => speakerHistory.push({ speaker, voice }),
        onSignal: (sig) => signals.push(sig),
        onReclaim,
      },
    });

    // Headless DOM guard works cleanly.
    expect(visor.mountOverlay()).toBe(false);
    expect(visor.state).toBe('idle');
    expect(visor.seraphimSeeded).toBe(false);
    expect(visor.uncompliant).toBe(false);

    // 1. idle -> orion_intro (freezes husks, gold vignette, ORION-0 speaks first in orion_ai).
    expect(visor.handleDirectorCall(SUMP_CALLS.seraphimHijackStart)).toBe(true);
    expect(visor.state).toBe('orion_intro');
    expect(visor.husksFrozen).toBe(true);
    expect(onFreezeHusks).toHaveBeenCalledTimes(1);
    expect(visor.goldVignette).toBeGreaterThan(0);
    expect(visor.activeSpeaker).toBe(SUMP_SPEAKERS.orion);
    expect(visor.activeVoiceId).toBe(SUMP_VOICES.orion);
    expect(visor.unfoldProgress).toBe(0);

    // 2. orion_intro -> unfolding (sump.seraphimShiftVoice: 2 s 18-frame unfold, angel / seraphim).
    expect(visor.handleDirectorCall(SUMP_CALLS.seraphimShiftVoice)).toBe(true);
    expect(visor.state).toBe('unfolding');
    expect(visor.activeSpeaker).toBe(SUMP_SPEAKERS.angel);
    expect(visor.activeVoiceId).toBe(SUMP_VOICES.seraphim);

    visor.update(1.0, true);
    expect(visor.unfoldProgress).toBeCloseTo(0.5, 2);
    visor.update(1.0, true);
    expect(visor.unfoldProgress).toBe(1);
    expect(visor.unfoldFrame).toBe(SERAPHIM_UNFOLD_FRAMES);

    // 3. unfolding -> showing_48_cities (sump.seraphimShow48Cities: drives 48-city hologram).
    expect(visor.handleDirectorCall(SUMP_CALLS.seraphimShow48Cities)).toBe(true);
    expect(visor.state).toBe('showing_48_cities');
    expect(visor.hologram.isActive).toBe(true);
    visor.update(8.5, true);
    expect(visor.hologram.litCount).toBe(48);
    expect(visor.hologram.counterText).toBe('48 / 48');

    // 4. showing_48_cities -> council_reclaim (harsh Bureau override, telemetry packet corruption).
    expect(visor.handleDirectorCall(SUMP_CALLS.councilRegainControl)).toBe(true);
    expect(visor.state).toBe('council_reclaim');
    expect(visor.activeSpeaker).toBe(SUMP_SPEAKERS.council);
    expect(visor.activeVoiceId).toBe(SUMP_VOICES.council);
    expect(visor.goldVignette).toBe(0);
    expect(visor.goldScanlineAlpha).toBe(0);
    expect(visor.hologram.isActive).toBe(false);
    expect(visor.husksFrozen).toBe(false);
    expect(visor.visorCrackVisible).toBe(true);
    expect(visor.reclaimFlash).toBe(1);
    expect(visor.carrierDismissalMessage?.toLowerCase()).toContain('telemetry packet corruption');

    // Canonical mission-end flags: seraphimSeeded === true AND uncompliant === false!
    const snap = visor.getSnapshot();
    expect(snap.seraphimSeeded).toBe(true);
    expect(snap.uncompliant).toBe(false);
    expect(signals).toContain(SUMP_SIGNALS.seraphimHackDone);
    expect(onReclaim).toHaveBeenCalledWith(
      expect.objectContaining({
        seraphimSeeded: true,
        uncompliant: false,
      }),
    );

    // Reclaim flash decays cleanly while seeded/compliant flags and hairline crack remain.
    visor.update(2.0);
    expect(visor.reclaimFlash).toBe(0);
    expect(visor.seraphimSeeded).toBe(true);
    expect(visor.uncompliant).toBe(false);
    expect(visor.visorCrackVisible).toBe(true);

    expect(stateHistory).toEqual([
      'orion_intro',
      'unfolding',
      'showing_48_cities',
      'council_reclaim',
    ]);
    expect(speakerHistory).toEqual([
      { speaker: SUMP_SPEAKERS.orion, voice: SUMP_VOICES.orion },
      { speaker: SUMP_SPEAKERS.angel, voice: SUMP_VOICES.seraphim },
      { speaker: SUMP_SPEAKERS.council, voice: SUMP_VOICES.council },
    ]);

    visor.dispose();
  });
});
