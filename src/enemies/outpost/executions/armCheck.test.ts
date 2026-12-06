/**
 * The arm check (armCheck.ts). Two jobs:
 *
 * - **As a tool:** `node tools/arm-check.mjs <scene> [body]` runs this file with `ARM_SCENE` set (and `ARM_BODY`): the
 *   scene file in `scenes/` is played through the real hands and its report is written to `tools/out/arms/`.
 * - **As a test:** with nothing set, it holds the tool to the template scene: `katanaRise` on both its bodies has nothing
 *   over the limits, and the report says what it should.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WRIST_CUT_END, armCheck, armText } from './armCheck';
import type { Body, ExecScene } from './scene';
import katanaRise, { CUT, STOP } from './scenes/katanaRise';

/** Every scene file, loaded only when asked for (the tests beside them are left out). */
const FILES = import.meta.glob<{ default: ExecScene }>(['./scenes/*.ts', '!./scenes/*.test.ts']);
const asked = process.env.ARM_SCENE;

describe.runIf(asked)('the arm check, as a tool', () => {
  it(`reports ${asked}`, async () => {
    const name = asked!.replace(/^.*\//, '').replace(/\.ts$/, '');
    const load = FILES[`./scenes/${name}.ts`];
    if (!load) throw new Error(`no scene file scenes/${name}.ts (there are: ${Object.keys(FILES).map(f => f.slice(9, -3)).join(', ')})`);
    const scene = (await load()).default;
    if (!scene || typeof scene !== 'object' || !('left' in scene)) throw new Error(`scenes/${name}.ts has no scene as its default export`);
    const bodies = process.env.ARM_BODY ? [process.env.ARM_BODY as Body] : scene.bodies.length > 0 ? scene.bodies : (['stand'] as Body[]);
    mkdirSync('tools/out/arms', { recursive: true });
    for (const body of bodies) writeFileSync(`tools/out/arms/${name}-${body}.txt`, `${armText(armCheck(scene, body))}\n`);
  });
});

describe.runIf(!asked)('the arm check, on the template scene', () => {
  for (const body of ['stand', 'kneel'] as const) {
    it(`katanaRise on ${body}: nothing over the limits, and the cut's numbers are the scene's own`, () => {
      const r = armCheck(katanaRise, body);
      expect(r.notes).toEqual([]);
      expect(r.over, armText(r)).toEqual([]);
      // The same hands as the game's: both wrists inside the limit for the ends of a big cut, no sleeve end shown.
      expect(r.worst.R.wrist).toBeLessThanOrEqual(WRIST_CUT_END);
      expect(r.worst.L.wrist).toBeLessThanOrEqual(WRIST_CUT_END);
      expect(r.rows.some(row => row.sleeve)).toBe(false);
      // The one cut: the edge leads, the point goes further than the hands (law 4), a metre and more (K4).
      expect(r.cuts).toHaveLength(1);
      const c = r.cuts[0]!;
      expect(c.from).toBe(CUT);
      expect(c.to).toBe(STOP);
      expect(c.kind).toBe('edge');
      expect(c.lead).toBeLessThanOrEqual(15);
      expect(c.tip).toBeGreaterThan(1);
      expect(c.hands).toBeGreaterThan(0.3);
      expect(c.hands).toBeLessThan(c.tip);
      // Both hands on the hilt through the cut, and held still at the top of the wind-up and at the stop.
      const at = (t: number) => r.rows.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
      for (const t of [CUT - 0.02, STOP + 0.06]) {
        expect(at(t).R.shown && at(t).L.shown).toBe(true);
        expect(at(t).R.held && at(t).L.held).toBe(true);
        expect(at(t).prop?.id).toBe('katana');
      }
      expect(at((CUT + STOP) / 2).R.held).toBe(false);
      // The text: the headline, the cut, a row a key time.
      const text = armText(r);
      expect(text).toContain('Nothing over the limits.');
      expect(text).toContain(`CUT ${CUT} to ${STOP} s: the edge leads`);
      expect(text.split('\n').filter(l => /^ {2}\d\.\d\d /.test(l)).length).toBe(r.keys.length);
    });
  }

  it('says what is wrong, in plain words: a blade rolled a quarter turn in the cut, and a hand keyed out of reach', () => {
    // The same scene with its blade posed flat side first: the edge no longer leads.
    const pose = katanaRise.hooks!.frame!;
    const flat: ExecScene = {
      ...katanaRise,
      hooks: {
        ...katanaRise.hooks,
        frame: (api, t, dt) => {
          const k = api.katana;
          const turned = { ...k, pose: (g: never, d: { clone(): { cross(e: unknown): unknown } }, e: unknown, grip: never, turn: never) => k.pose(g, d as never, d.clone().cross(e) as never, grip, turn) };
          pose(new Proxy(api, { get: (o, key) => (key === 'katana' ? turned : (o as never)[key]) }), t, dt);
        },
      },
    };
    const r = armCheck(flat, 'stand');
    expect(r.over.some(o => /the edge does not lead the cut/.test(o))).toBe(true);
    expect(armText(r)).toContain('OVER THE LIMITS');
    // A right hand keyed 0.9 m out in the middle of the screen, in a scene with no hook to move it.
    const far: ExecScene = {
      ...katanaRise, hooks: undefined, props: [], cuts: [], turns: [],
      right: [{ ...katanaRise.right[0]!, at: { view: [0.1, -0.2, -0.9] } }, katanaRise.right[1]!],
    };
    const f = armCheck(far, 'stand');
    expect(f.over.some(o => /right palm .* from the eye on the screen/.test(o))).toBe(true);
  });
});
