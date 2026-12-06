/**
 * The arm check (armCheck.ts). Two jobs:
 *
 * - **As a tool:** `node tools/arm-check.mjs <scene> [body] [lie]` runs this file with `ARM_SCENE` set (and `ARM_BODY`,
 *   `ARM_LIE`): the scene file in `scenes/` is played through the real hands and its report is written to `tools/out/arms/`.
 *   A `downed` man is played lying each way (back, front, side) unless one is asked for; a `floor` man on his front.
 * - **As a test:** with nothing set, it holds the tool to the template scene: `katanaRise` on both its bodies has nothing
 *   over the limits, and the report says what it should.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LIES, WRIST_CUT_END, armCheck, armText, stageStandIn, twistAbout, type Lie } from './armCheck';
import { topOf, victimPoint, type Body, type ExecScene } from './scene';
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
    const asLie = process.env.ARM_LIE as Lie | undefined;
    if (asLie && !LIES.includes(asLie)) throw new Error(`no such way to lie: ${asLie} (there are: ${LIES.join(', ')})`);
    for (const body of bodies) {
      if (body !== 'floor' && body !== 'downed') {
        writeFileSync(`tools/out/arms/${name}-${body}.txt`, `${armText(armCheck(scene, body))}\n`);
        continue;
      }
      // A ragdoll lands any way up; a floored man is scripted face down.
      const lies: readonly Lie[] = asLie ? [asLie] : body === 'downed' ? LIES : ['front'];
      for (const lie of lies) writeFileSync(`tools/out/arms/${name}-${body}-${lie}.txt`, `${armText(armCheck(scene, body, { lie }))}\n`);
    }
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

describe.runIf(!asked)('the arm check: its stand-ins and its roll', () => {
  it('a still blade whose quaternion changes sign is no turn (the false 359 degree roll)', () => {
    const axis = new THREE.Vector3(0, 0, -1);
    // An edge pointing straight up: half a turn about the blade from the rest frame.
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI));
    const still = new THREE.Quaternion(-q.x, -q.y, -q.z, -q.w);
    expect(Math.abs(twistAbout(q, still, new THREE.Vector3(0, 0, -1).applyQuaternion(q)))).toBeLessThan(1e-6);
    // A real 3 degree twist reads 3 degrees whichever sign the next quaternion carries.
    const turn = new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(3));
    const next = turn.clone().multiply(q);
    expect(THREE.MathUtils.radToDeg(twistAbout(q, next, axis))).toBeCloseTo(3, 4);
    const flipped = new THREE.Quaternion(-next.x, -next.y, -next.z, -next.w);
    expect(THREE.MathUtils.radToDeg(twistAbout(q, flipped, axis))).toBeCloseTo(3, 4);
    // Every frame's twist stays inside half a turn.
    for (let i = 0; i < 50; i++) {
      const r = new THREE.Quaternion().random();
      const t = twistAbout(r, new THREE.Quaternion(-r.x, -r.y, -r.z, -r.w), axis);
      expect(Math.abs(t)).toBeLessThan(1e-6);
    }
  });

  it('a lying stand-in lies on the floor, the way asked: back, front or side', () => {
    const up = (char: Parameters<typeof topOf>[0], p: Parameters<typeof topOf>[1]) => victimPoint(char, p, undefined, new THREE.Vector3());
    for (const body of ['floor', 'downed'] as const) {
      for (const lie of LIES) {
        const st = stageStandIn(body, 0.8, { lie });
        expect(st.lie).toBe(lie);
        const chest = up(st.char, 'core');
        const head = up(st.char, 'head');
        // Down on the floor: his chest and head under 0.4 m, the top of his chest under half a metre.
        expect(chest.y).toBeLessThan(0.4);
        expect(chest.y).toBeGreaterThan(0.1);
        expect(head.y).toBeLessThan(0.4);
        expect(topOf(st.char, 'core', new THREE.Vector3()).y).toBeLessThan(0.5);
        // His chest faces up on his back, down on his front, level on his side.
        const front = new THREE.Vector3(0, 0, 1).applyQuaternion(st.char.bones[2]!.getWorldQuaternion(new THREE.Quaternion()));
        if (lie === 'back') expect(front.y).toBeGreaterThan(0.9);
        if (lie === 'front') expect(front.y).toBeLessThan(-0.9);
        if (lie === 'side') {
          expect(Math.abs(front.y)).toBeLessThan(0.2);
          expect(up(st.char, 'flankR').y).toBeGreaterThan(up(st.char, 'flankL').y + 0.2);
        }
        if (body === 'downed') {
          // Where he fell: the floor under his head `dist` straight ahead of the player, his length across the view.
          expect(head.x).toBeCloseTo(0, 6);
          expect(head.z).toBeCloseTo(-0.8, 6);
          expect(Math.abs(chest.x - head.x)).toBeGreaterThan(0.3);
          expect(st.ragdoll).toBe(true);
        } else {
          // A floored man where the core slides him: his root `dist` off, his head toward the player.
          expect(st.char.root.position.z).toBeCloseTo(-0.8, 6);
          expect(head.z).toBeGreaterThan(chest.z + 0.3);
        }
      }
    }
    // A `ground` scene's anchor sits `dist` off, not his head.
    const g = stageStandIn('floor', 0.7, { lie: 'back', anchor: 'core' });
    expect(victimPoint(g.char, 'core', undefined, new THREE.Vector3()).z).toBeCloseTo(-0.7, 6);
    expect(g.laid).toBe(true);
    // Standing and kneeling are as before.
    expect(stageStandIn('stand', 1.1).lie).toBeNull();
    expect(stageStandIn('kneel', 0.9).pos.y).toBeCloseTo(-0.46, 6);
  });

  it('plays a scene on a man lying down and says how he lies', () => {
    for (const [body, lie, words] of [['floor', 'front', 'on his front'], ['downed', 'back', 'on his back'], ['downed', 'side', 'on his left side']] as const) {
      const r = armCheck(katanaRise, body, { lie });
      expect(r.lie).toBe(lie);
      expect(r.notes.some(n => /no stand-in/.test(n))).toBe(false);
      const text = armText(r);
      expect(text).toContain(words);
      expect(text).toContain(body === 'downed' ? 'where he fell' : 'where the core puts a floored man');
    }
    // Left out, a floored man is face down and a downed man on his back.
    expect(armCheck(katanaRise, 'floor').lie).toBe('front');
    expect(armCheck(katanaRise, 'downed').lie).toBe('back');
    expect(armCheck(katanaRise, 'stand').lie).toBeNull();
  });
});
