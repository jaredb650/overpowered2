import { describe, expect, it } from 'vitest';
import { CAVITY, CavitationTuning, cavityEnvelope, cavityOf, cavitySize } from './cavitation';
import { BONE_TEXTURE_SIZE, CAV_PULSES, CAV_TEXELS, CAVITY_VERTEX, EXTRA_ALL, EXTRA_CAV, EXTRA_TEXELS } from '../characters/anatomy/glsl';

describe('temporary cavitation: the envelope', () => {
  const T = CavitationTuning;

  it('is nothing before the hit and from its life on', () => {
    expect(cavityEnvelope(-0.01)).toBe(0);
    expect(cavityEnvelope(0)).toBe(0);
    expect(cavityEnvelope(T.life)).toBe(0);
    expect(cavityEnvelope(1)).toBe(0);
  });

  it('peaks at 1 after a fast rise of about 40 ms, and never goes higher', () => {
    expect(T.rise).toBeCloseTo(0.04, 5);
    expect(cavityEnvelope(T.rise)).toBeCloseTo(1, 6);
    expect(cavityEnvelope(T.rise * 0.5)).toBeGreaterThan(0.5);
    let most = 0;
    for (let t = 0; t < T.life; t += 0.0005) most = Math.max(most, cavityEnvelope(t));
    expect(most).toBeLessThanOrEqual(1 + 1e-9);
  });

  it('outlasts the muzzle flash: over half height for about 100 ms, and still most of the way up 100 ms after the hit', () => {
    let above = 0, afterFlash = 0;
    for (let t = 0; t < T.life; t += 0.0001) {
      if (cavityEnvelope(t) <= 0.5) continue;
      above += 0.0001;
      if (t > 0.05) afterFlash += 0.0001;
    }
    expect(above).toBeGreaterThan(0.095);
    expect(afterFlash).toBeGreaterThan(0.06);
    expect(cavityEnvelope(0.1)).toBeGreaterThan(0.6);
  });

  it('is continuous through the peak', () => {
    expect(Math.abs(cavityEnvelope(T.rise - 1e-6) - cavityEnvelope(T.rise + 1e-6))).toBeLessThan(1e-3);
  });

  it('collapses past rest once by a little, then wobbles back up a little', () => {
    let dip = 0, dipAt = 0;
    for (let t = T.rise; t < T.life; t += 0.0005) {
      const e = cavityEnvelope(t);
      if (e < dip) { dip = e; dipAt = t; }
    }
    expect(dip).toBeLessThan(-0.1);
    expect(dip).toBeGreaterThan(-0.3);
    let rebound = 0;
    for (let t = dipAt; t < T.life; t += 0.0005) rebound = Math.max(rebound, cavityEnvelope(t));
    expect(rebound).toBeGreaterThan(0.01);
    expect(rebound).toBeLessThan(0.1);
  });

  it('has as good as died away by 375 ms and is gone by 500 ms', () => {
    for (let t = 0.375; t < 0.6; t += 0.001) expect(Math.abs(cavityEnvelope(t))).toBeLessThan(0.03);
    expect(T.life).toBeLessThanOrEqual(0.5);
  });
});

describe('temporary cavitation: which rounds, how big', () => {
  it('rifles and snipers swell the skin, the Awl most of all', () => {
    for (const id of ['harrow', 'shear', 'flail', 'gimlet', 'sabot', 'awl', 'piledriver']) expect(cavityOf('bullet', id)).toBeGreaterThanOrEqual(0.8);
    const awl = cavityOf('bullet', 'awl');
    for (const [id, k] of Object.entries(CAVITY)) if (id !== 'awl') expect(k).toBeLessThan(awl);
  });

  it('pistol and SMG rounds a trace at most', () => {
    for (const id of ['smg', 'rivet', 'judge', 'ultramag', 'autoraffica']) expect(cavityOf('bullet', id)).toBeLessThanOrEqual(0.4);
  });

  it('pellets, shotguns, melee, blasts, fire, stakes, cannon and the Lance none', () => {
    expect(cavityOf('pellet', 'harrow')).toBe(0);
    for (const id of ['shotgun', 'thresher', 'deuce', 'billhook', 'mattock', 'sword', 'knife', 'crowbar', 'shovel', 'baton',
      'rocket', 'mgl', 'satchel', 'howitzer', 'autocannon', 'buzzsaw', 'stakegun', 'gaff', 'lance', 'kiln']) {
      expect(cavityOf('bullet', id)).toBe(0);
    }
    for (const type of ['melee', 'slash', 'explosive', 'fire', 'crush', 'shock', 'true']) expect(cavityOf(type, 'awl')).toBe(0);
  });

  it('is about a centimetre high and grapefruit wide for a rifle, watermelon wide for the Awl, small for pistols', () => {
    const out = { height: 0, radius: 0 };
    const strength = CavitationTuning.strength;
    CavitationTuning.strength = 1;
    cavitySize(1, 1, out);
    expect(out.height).toBeCloseTo(0.01, 6);
    expect(out.radius).toBeCloseTo(0.05, 6); // 1/e radius; the visible swell is about 12 cm across
    cavitySize(cavityOf('bullet', 'awl'), 1, out);
    expect(out.height).toBeGreaterThan(0.018);
    expect(out.height).toBeLessThan(0.022);
    expect(out.radius).toBeGreaterThan(0.095); // 0.10: about 25 to 30 cm across
    expect(out.radius).toBeLessThan(0.11);
    cavitySize(cavityOf('bullet', 'smg'), 1, out);
    expect(out.radius).toBeGreaterThanOrEqual(CavitationTuning.minRadius);
    expect(out.radius).toBeLessThan(0.02);
    // The one number: it scales the height, never the width.
    CavitationTuning.strength = 2;
    cavitySize(1, 1, out);
    expect(out.height).toBeCloseTo(0.02, 6);
    expect(out.radius).toBeCloseTo(0.05, 6);
    CavitationTuning.strength = 0;
    expect(cavitySize(1.6, 1, out).height).toBe(0);
    CavitationTuning.strength = strength;
  });
});

describe('temporary cavitation: texels and shader', () => {
  it('keeps its pulses after the texels a severed limb or a corpse copies, and they fit the biggest rig', () => {
    expect(EXTRA_CAV).toBe(EXTRA_TEXELS);
    expect(EXTRA_ALL).toBe(EXTRA_TEXELS + CAV_PULSES * CAV_TEXELS);
    expect(46 * 4 + EXTRA_ALL).toBeLessThanOrEqual(BONE_TEXTURE_SIZE * BONE_TEXTURE_SIZE);
  });

  it('reads its slots, skips an empty one, and leaves plate alone', () => {
    expect(CAVITY_VERTEX).toContain(`#define OP2_CAV ${EXTRA_CAV}`);
    expect(CAVITY_VERTEX).toContain('if (t0.w == 0.0) continue;');
    expect(CAVITY_VERTEX).toContain('step(0.5, plate)');
  });
});
