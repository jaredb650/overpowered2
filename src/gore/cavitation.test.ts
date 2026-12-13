import { describe, expect, it } from 'vitest';
import { CAVITY, CavitationTuning, cavityEnvelope, cavityGirth, cavityOf, cavityPush, cavitySize, headBurstSwell, headRingRadius, PELLET_CAVITY, PELLET_MAX, SHOTGUNS, shotgunWeight } from './cavitation';
import { DevFlags } from '../core/devflags';
import { MAX_WOUNDS } from '../characters/anatomy/wounds';
import { BONE_TEXTURE_SIZE, CAV_PULSES, CAV_TEXELS, CAVITY_VERTEX, EXTRA_ALL, EXTRA_CAV, EXTRA_IDENTITY, EXTRA_REOPEN, REOPEN_SITES, EXTRA_STRATA, EXTRA_TEXELS } from '../characters/anatomy/glsl';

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
  it('rifles and snipers swell the skin, the Awl most of the player\'s small arms; heavier calibres more', () => {
    for (const id of ['harrow', 'shear', 'flail', 'gimlet', 'sabot', 'awl', 'piledriver', 'buzzsaw']) expect(cavityOf('bullet', id)).toBeGreaterThanOrEqual(0.8);
    const awl = cavityOf('bullet', 'awl');
    for (const id of ['harrow', 'shear', 'flail', 'gimlet', 'bodkin', 'sabot', 'buzzsaw', 'metalstorm', 'ultramag', 'judge', 'smg', 'rivet', 'autoraffica', 'billhook']) {
      expect(cavityOf('bullet', id)).toBeLessThan(awl);
    }
    // The Mattock's slug, with the shotguns' boost (owner, 2026-12-03), outdoes it.
    expect(cavityOf('bullet', 'mattock')).toBeGreaterThan(awl);
    // The Piledriver's heavy round (owner, 2026-12-03) and the Frame's 30 mm outdo it; the 7.62 mm Trommel does not.
    expect(cavityOf('bullet', 'piledriver')).toBeGreaterThan(awl);
    expect(cavityOf('bullet', 'frame_vulcan30_ap')).toBeGreaterThan(awl);
  });

  it('pistol and SMG rounds a trace at most', () => {
    for (const id of ['smg', 'rivet', 'judge', 'ultramag', 'autoraffica']) expect(cavityOf('bullet', id)).toBeLessThanOrEqual(0.4);
  });

  it('every shotgun\'s pellets swell (merged a blast at a time), slugs as one heavy round', () => {
    for (const id of ['shotgun', 'thresher', 'deuce', 'billhook', 'mattock']) {
      expect(cavityOf('pellet', id)).toBeGreaterThan(0);
      expect(PELLET_CAVITY[id]).toBeLessThan(0.3);
    }
    // A blast's whole load at point blank is about a rifle round's; the Mattock's a heavy one.
    const blast = (id: string, pellets: number) => PELLET_CAVITY[id]! * pellets;
    for (const [id, n] of [['shotgun', 6], ['thresher', 4], ['billhook', 6]] as const) {
      expect(blast(id, n)).toBeGreaterThan(0.9);
      expect(blast(id, n)).toBeLessThan(1.3);
    }
    expect(blast('deuce', 8)).toBeGreaterThan(1.1);
    expect(blast('mattock', 13)).toBeGreaterThan(1.5);
    expect(cavityOf('bullet', 'mattock')).toBeGreaterThanOrEqual(1.4);
    expect(cavityOf('bullet', 'billhook')).toBeGreaterThanOrEqual(1.1);
    // Loads: flechettes are many thin darts, dragon's breath light; rubber and flash nothing.
    expect(cavityOf('pellet', 'shotgun', 'flechette')).toBeLessThan(cavityOf('pellet', 'shotgun'));
    expect(cavityOf('pellet', 'mattock', 'rubber')).toBe(0);
    expect(cavityOf('bullet', 'harrow', 'hp')).toBeGreaterThan(cavityOf('bullet', 'harrow'));
    expect(cavityOf('bullet', 'harrow', 'ap')).toBeLessThan(cavityOf('bullet', 'harrow'));
  });

  it('slow projectiles, melee, blasts, fire, the Lance and bursting shells none', () => {
    for (const id of ['stakegun', 'gaff', 'lance', 'kiln', 'sword', 'knife', 'crowbar', 'shovel', 'baton', 'rocket', 'mgl', 'satchel',
      'howitzer', 'autocannon', 'quiver', 'autoclave', 'warthog', 'chopper_cannon', 'frame_vulcan30_he', 'ally_tiamat_vulcan30']) {
      expect(cavityOf('bullet', id)).toBe(0);
    }
    for (const id of ['stakegun', 'gaff', 'lance']) expect(cavityOf('pellet', id)).toBe(0);
    for (const type of ['melee', 'slash', 'explosive', 'fire', 'crush', 'shock', 'true']) {
      expect(cavityOf(type, 'awl')).toBe(0);
      expect(cavityOf(type, 'shotgun')).toBe(0);
    }
  });

  it('is 2 cm high and grapefruit wide for a rifle, 4.5 cm and watermelon wide for the Awl, small for pistols, at 1x', () => {
    const out = { height: 0, radius: 0 };
    const strength = CavitationTuning.strength;
    CavitationTuning.strength = 1;
    cavitySize(1, 1, out);
    expect(out.height).toBeCloseTo(0.022, 6);
    expect(out.radius).toBeCloseTo(0.05, 6); // 1/e radius; the visible swell is about 12 cm across
    cavitySize(cavityOf('bullet', 'awl'), 1, out);
    expect(out.height).toBeGreaterThan(0.04);
    expect(out.height).toBeLessThan(0.05);
    expect(out.radius).toBeGreaterThan(0.095); // 0.10: about 25 to 30 cm across
    expect(out.radius).toBeLessThan(0.11);
    cavitySize(cavityOf('bullet', 'smg'), 1, out);
    expect(out.radius).toBeGreaterThanOrEqual(CavitationTuning.minRadius);
    expect(out.radius).toBeLessThan(0.02);
    CavitationTuning.strength = strength;
  });

  it('follows the slider on a curve: 5x about 3.7 times 1x, 10x about 6.6 times; the width never changes; 0 is off', () => {
    const out = { height: 0, radius: 0 };
    const strength = CavitationTuning.strength;
    const at = (s: number): number => { CavitationTuning.strength = s; return cavitySize(1.6, 1, out).height; };
    const one = at(1);
    expect(at(5) / one).toBeGreaterThan(3.4);
    expect(at(5) / one).toBeLessThan(4);
    expect(at(10) / one).toBeGreaterThan(6.2);
    expect(at(10) / one).toBeLessThan(7);
    expect(at(10)).toBeGreaterThan(0.28); // the Awl at 10x: 30 cm
    for (let s = 1; s < 10; s += 0.5) expect(at(s + 0.5)).toBeGreaterThan(at(s));
    CavitationTuning.strength = 7;
    expect(cavitySize(1, 1, out).radius).toBeCloseTo(0.05, 6);
    expect(at(0)).toBe(0);
    CavitationTuning.strength = strength;
  });

  it('balloons a part as thick as its hit capsule, never narrower than the bump', () => {
    expect(cavityGirth(0.1, 0.16)).toBeCloseTo(CavitationTuning.girth * 0.16, 6);
    expect(cavityGirth(0.1, 0.03)).toBe(0.1);
    expect(cavityGirth(0.05, 0)).toBe(0.05);
  });
});

/**
 * The owner saw nothing in play even at 10x (2026-12-02): the swell pushed the skin only along its normal, so round the
 * entry it came straight at the shooter and the outline did not move. Now the part struck balloons away from the path.
 * A trunk struck square on, seen along the path: its edge is 24 cm to the side of the path, its skin facing sideways.
 */
describe('temporary cavitation: the outline, from the shooter', () => {
  const T = CavitationTuning;
  const chestGirth = cavityGirth(0.1, 0.16); // the Awl's width, a 1.85 m chest's capsule
  const path = [0, 0, -T.reach] as const; // into the body along -z, from a shooter on +z
  const entry = [0, 1.3, 0.12] as const;
  const awl = (strength: number): number => {
    const was = T.strength;
    T.strength = strength;
    const h = cavitySize(1.6, 1, { height: 0, radius: 0 }).height;
    T.strength = was;
    return h;
  };
  const side = (height: number): number => cavityPush([0.24, 1.3, 0.02], [1, 0, 0], entry, path, 0.1, chestGirth, height)[0];

  it('moves the edge of the trunk out sideways: small at 1x, plain at 5x, a yoga ball at 10x', () => {
    expect(side(awl(1))).toBeGreaterThan(0.03);
    expect(side(awl(1))).toBeLessThan(0.05);
    expect(side(awl(5))).toBeGreaterThan(0.12);
    expect(side(awl(10))).toBeGreaterThan(0.2);
    expect(side(awl(10))).toBeGreaterThan(side(awl(5)) * 1.4);
    // The other side goes the other way: the trunk widens on both.
    expect(cavityPush([-0.24, 1.3, 0.02], [-1, 0, 0], entry, path, 0.1, chestGirth, awl(10))[0]).toBeLessThan(-0.17);
  });

  it('only stands out a little toward the shooter at the entry (the bump), so it never makes a spike', () => {
    const m = cavityPush(entry, [0, 0, 1], entry, path, 0.1, chestGirth, awl(10));
    expect(m[2]).toBeGreaterThan(0);
    expect(m[2]).toBeLessThanOrEqual(T.bumpCap * 0.1 + 1e-9);
  });

  it('never folds the skin over itself: further from the path always stays further, out to the girth cut', () => {
    for (const girth of [cavityGirth(0.1, 0.05), chestGirth]) {
      let last = -Infinity;
      for (let r = 0.001; r < girth * 2.2; r += 0.002) {
        const moved = r + cavityPush([r, 1.3, 0.02], [1, 0, 0], entry, path, 0.1, girth, awl(10))[0];
        expect(moved).toBeGreaterThan(last);
        last = moved;
      }
    }
  });

  it('keeps the head still on a body shot: a smooth fade round the base of the neck, nothing above it', () => {
    const neck = 1.5, fade = T.headFade / 2;
    const at = (y: number): number => cavityPush([0.24, y, 0.02], [1, 0, 0], [0, y, 0.12], path, 0.1, chestGirth, awl(10), neck, fade)[0];
    expect(Math.abs(at(neck + fade + 0.01))).toBeLessThan(1e-9);
    expect(at(neck - fade - 0.01)).toBeGreaterThan(0.2);
    // Smooth through the fade: no step a centimetre wide moves the skin more than a fifth of the push.
    for (let y = neck - fade; y < neck + fade; y += 0.01) expect(Math.abs(at(y) - at(y + 0.01))).toBeLessThan(0.2 * at(neck - fade - 0.01));
  });

  it('is nothing past the reach of the path, and nothing with no height', () => {
    expect(cavityPush([0.1, 1.3, -0.5], [1, 0, 0], entry, path, 0.1, chestGirth, awl(10))).toEqual([0, 0, 0]);
    expect(cavityPush([0.24, 1.3, 0.02], [1, 0, 0], entry, path, 0.1, chestGirth, 0)).toEqual([0, 0, 0]);
  });
});

describe('temporary cavitation: texels and shader', () => {
  it('keeps its pulses after the texels a severed limb or a corpse copies, and they fit the biggest rig', () => {
    expect(EXTRA_CAV).toBe(EXTRA_TEXELS);
    expect(EXTRA_STRATA).toBe(EXTRA_TEXELS + CAV_PULSES * CAV_TEXELS);
    expect(EXTRA_IDENTITY).toBe(EXTRA_STRATA + MAX_WOUNDS);
    expect(EXTRA_REOPEN).toBe(EXTRA_IDENTITY + MAX_WOUNDS);
    expect(EXTRA_ALL).toBe(EXTRA_REOPEN + 1 + REOPEN_SITES * 2);
    expect(46 * 4 + EXTRA_ALL).toBeLessThanOrEqual(BONE_TEXTURE_SIZE * BONE_TEXTURE_SIZE);
  });

  it('reads its slots, skips an empty one, balloons away from the path, and moves plate with the skin', () => {
    expect(CAVITY_VERTEX).toContain(`#define OP2_CAV ${EXTRA_CAV}`);
    expect(CAVITY_VERTEX).toContain('if (t0.w == 0.0) continue;');
    expect(CAVITY_VERTEX).toContain('push += off * (amp');
    expect(CAVITY_VERTEX).toContain('smoothstep(t2.y - t2.z, t2.y + t2.z, p.y)');
    expect(CAVITY_VERTEX).not.toContain('step(0.5, plate)');
    expect(CAV_TEXELS).toBe(3);
  });
});

describe('temporary cavitation: the owner\'s 2026-12-03 playtest', () => {
  const T = CavitationTuning;

  it('is 10x by default', () => {
    expect(DevFlags.cavitation).toBe(10);
    expect(T.strength).toBe(10);
  });

  it('runs a head swelling to burst a quarter slower: the burst waits 50 ms (was 40), at its slowed peak', () => {
    expect(T.headSlow).toBe(1.25);
    expect(T.headBeat).toBeCloseTo(T.rise * T.headSlow, 9);
    expect(T.headBeat).toBeCloseTo(0.05, 9);
    // The body's swell is as it was.
    expect(T.rise).toBe(0.04);
    expect(T.life).toBe(0.5);
  });

  it('tears a ring that opens at once, races out early, and is full size at the burst', () => {
    const r = 0.1;
    expect(headRingRadius(-0.01, r)).toBeCloseTo(r * T.ringFrom, 9);
    expect(headRingRadius(0, r)).toBeCloseTo(r * T.ringFrom, 9);
    expect(headRingRadius(T.headBeat, r)).toBeCloseTo(r * T.ringTo, 9);
    expect(headRingRadius(1, r)).toBeCloseTo(r * T.ringTo, 9);
    // Half of its growth in the first 30 % of the beat, and it never shrinks.
    const half = r * (T.ringFrom + T.ringTo) / 2;
    expect(headRingRadius(T.headBeat * 0.3, r)).toBeGreaterThan(half);
    let last = 0;
    for (let t = 0; t <= T.headBeat * 1.2; t += 0.001) {
      const now = headRingRadius(t, r);
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
    // A hole on the shooter's side: smaller than the head at the start, most of its face at the burst.
    expect(T.ringFrom).toBeLessThan(0.5);
    expect(T.ringTo).toBeGreaterThan(0.6);
    expect(T.ringTo).toBeLessThan(1);
    // Scales with the head.
    expect(headRingRadius(0.02, 0.2)).toBeCloseTo(headRingRadius(0.02, 0.1) * 2, 9);
  });

  it('swells the Awl\'s headshot at 10x within the fold cap', () => {
    const out = { height: 0, width: 0, girth: 0, reach: 0 };
    const s = headBurstSwell(cavityOf('bullet', 'awl'), 1, 0.1, out)!;
    expect(s).not.toBeNull();
    expect(s.height).toBeLessThanOrEqual(T.foldCap * s.girth + 1e-9);
  });

  it('makes every shotgun\'s swell (pellets and slugs) half again as big, and nothing else\'s', () => {
    const size = { height: 0, radius: 0 };
    const w = shotgunWeight();
    expect(w).toBeCloseTo(1.5 ** (2 / 3), 9);
    for (const id of ['shotgun', 'thresher', 'deuce', 'billhook', 'mattock', 'ally_shotgun', 'frame_shotgun']) {
      expect(SHOTGUNS.has(id)).toBe(true);
      expect(cavityOf('pellet', id)).toBeCloseTo(PELLET_CAVITY[id]! * w, 9);
      // Size goes as weight^1.5: half again as high and as wide.
      const was = cavitySize(PELLET_CAVITY[id]! * 6, 1, size).height;
      expect(cavitySize(cavityOf('pellet', id) * 6, 1, size).height / was).toBeCloseTo(1.5, 6);
    }
    for (const id of ['mattock', 'billhook']) expect(cavityOf('bullet', id)).toBeCloseTo(CAVITY[id]! * w, 9);
    // Rifles and fragments as they were.
    for (const id of ['awl', 'harrow', 'sabot']) expect(cavityOf('bullet', id)).toBe(CAVITY[id]);
    for (const id of ['sabot', 'autocannon', 'rocket', 'quiver_flechette']) expect(cavityOf('pellet', id)).toBe(PELLET_CAVITY[id]);
    // The biggest blast goes up with them.
    expect(PELLET_MAX).toBeCloseTo(2 * w, 9);
  });

  it('keeps the biggest shotgun swell inside the fold cap: the skin never turns inside out', () => {
    const size = { height: 0, radius: 0 };
    cavitySize(PELLET_MAX, 1, size);
    const girth = cavityGirth(size.radius, 0.17);
    const out: [number, number, number] = [0, 0, 0];
    let most = 0;
    for (let x = 0; x <= girth * 2.2; x += girth / 40) {
      cavityPush([x, 0, 0], [0, 0, 1], [0, 0, 0], [0, 0, -T.reach], size.radius, girth, size.height, 0, 0, out);
      most = Math.max(most, Math.hypot(out[0], out[1]));
    }
    expect(most).toBeLessThanOrEqual(T.foldCap * girth + 1e-9);
  });
});
