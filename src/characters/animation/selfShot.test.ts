/** The cornered man's end as numbers: the order of its beats, where the gun is at each, and that nothing in it jumps. */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newSelfPose, selfPose, SELF_DRAW_AT, SELF_LINE_AT, SELF_SHOT_AT, type SelfPose } from './selfShot';

const at = (t: number): SelfPose => selfPose(t, newSelfPose());

describe('the selfShot timeline', () => {
  it('starts from his own pose and takes the gun over within the reach to the holster', () => {
    expect(at(0).w).toBe(0);
    expect(at(SELF_DRAW_AT).w).toBe(1);
    expect(at(SELF_SHOT_AT).w).toBe(1);
  });

  it('beats in order: the hand on the holster, his words as it comes clear, the shot after a beat at his head', () => {
    expect(SELF_DRAW_AT).toBeLessThan(SELF_LINE_AT);
    expect(SELF_LINE_AT).toBeLessThan(1);
    // Room for a three-second line before the shot.
    expect(SELF_SHOT_AT - SELF_LINE_AT).toBeGreaterThanOrEqual(3.2);
    // At his head for over a second and a half before it.
    const first = [...Array(400).keys()].map(i => i / 100).find(t => at(t).head >= 0.999)!;
    expect(SELF_SHOT_AT - first).toBeGreaterThan(1.5);
  });

  it('holds the gun muzzle down at his right hip on the draw, low in front while he looks at it, then into his right temple', () => {
    const hip = at(SELF_DRAW_AT);
    expect(hip.cx).toBeLessThan(-0.1);
    expect(hip.cy).toBeLessThan(-0.3);
    expect(hip.pitch).toBeGreaterThan(1.3);
    const look = at(1.2);
    expect(look.cz).toBeGreaterThan(0.2);
    expect(look.nod).toBeGreaterThan(0.4);
    const temple = at(2.5);
    expect(temple.head).toBe(1);
    // Out to his right of the head, the muzzle turned to his left: into it.
    expect(temple.hx).toBeLessThan(-0.1);
    expect(temple.yaw).toBeGreaterThan(1.3);
    expect(temple.yaw).toBeLessThan(Math.PI / 2 + 0.1);
    // His head turned and tilted away from it, and shaking harder than when he drew.
    expect(temple.turn).toBeGreaterThan(0.2);
    expect(temple.tilt).toBeLessThan(-0.1);
    expect(at(3.5).shake).toBeGreaterThan(at(0.6).shake * 2);
  });

  it('falters once and presses again before the shot', () => {
    const off = at(3.0), on = at(2.6), again = at(3.5);
    expect(off.hx).toBeLessThan(on.hx - 0.04);
    expect(again.hx).toBeCloseTo(on.hx, 2);
    expect(again.turn).toBeGreaterThan(on.turn);
  });

  it('never jumps: every value moves smoothly at 60 frames a second', () => {
    let last = at(0);
    for (let t = 1 / 60; t <= SELF_SHOT_AT + 0.5; t += 1 / 60) {
      const now = at(t);
      for (const k of Object.keys(now) as (keyof SelfPose)[]) expect(Math.abs(now[k] - last[k]), `${k} at ${t.toFixed(2)}`).toBeLessThan(0.12);
      last = now;
    }
  });
});

describe('his last words', () => {
  const rows = (JSON.parse(readFileSync('src/enemies/outpost/chatter/lines.json', 'utf8')) as { id: string; concept: string; personality: string | null }[])
    .filter(r => r.concept === 'selfEnd');
  const suffix: Record<string, string> = { veteran: 't2', stickler: 't3', rookie: 't4', wiseguy: 't5' };

  it('three lines in each personality\'s own voice, each over before the shot', () => {
    expect(rows).toHaveLength(12);
    for (const p of Object.keys(suffix)) expect(rows.filter(r => r.personality === p)).toHaveLength(3);
    const manifest = JSON.parse(readFileSync('public/audio/chatter/manifest.json', 'utf8')) as { clips: string[] };
    for (const r of rows) {
      const key = `${r.id}.${suffix[r.personality!]}`;
      expect(manifest.clips, key).toContain(key);
      const file = `public/audio/chatter/${key}.mp3`;
      expect(existsSync(file), file).toBe(true);
      // 32 kbit/s mono: the size is the length.
      const seconds = (statSync(file).size * 8) / 32000;
      expect(seconds, key).toBeLessThan(SELF_SHOT_AT - SELF_LINE_AT - 0.1);
    }
  });
});
