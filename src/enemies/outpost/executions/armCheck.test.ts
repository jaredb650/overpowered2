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
import { palmOf } from '../../../weapons/viewmodels/execution';
import { poseKatana } from '../../../weapons/viewmodels/katanaKit';
import { LIES, WRIST_CUT_END, armCheck, armText, realHands, stageStandIn, twistAbout, wristOf, type Lie } from './armCheck';
import { topOf, victimPoint, type Body, type ExecScene } from './scene';
import katanaRise, { CUT, STOP } from './scenes/katanaRise';

/** Every scene file, loaded only when asked for (the tests beside them are left out). */
const FILES = import.meta.glob<{ default: ExecScene }>(['./scenes/*.ts', '!./scenes/*.test.ts']);
const asked = process.env.ARM_SCENE;

describe.runIf(asked)('the arm check, as a tool', () => {
  it(`reports ${asked}`, async () => {
    const name = asked!.replace(/^.*\//, '').replace(/\.ts$/, '');
    const load = FILES[`./scenes/${name}.ts`];
    // Grouped sets such as the Claymore share a module. They are still addressable by scene id.
    const scene = load ? (await load()).default : (await import('./registry')).SCENES.find(s => s.id === name);
    if (!scene || typeof scene !== 'object' || !('left' in scene)) throw new Error(`no execution scene named ${name}`);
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

/**
 * The left palm on the pommel slides round it inside a `turns` window (ExecHands.slideOnEnds): a reverse-grip stab whose
 * blade turns 90 degrees clockwise about its own length from TWIST_FROM to TWIST_TO, the left palm flat on the pommel.
 */
const TWIST_FROM = 0.3;
const TWIST_TO = 0.6;
// A stab straight down in front, right of the middle; both wrists start near 14 degrees (scanned with the arm check).
const GUARD = new THREE.Vector3(0.1, -0.3, -0.5);
const DIR = new THREE.Vector3(0.2, -1, -0.3).normalize();
const EDGE0 = new THREE.Vector3(1, 0, 0);
/** +1 clockwise as the player sees it, looking down the blade from the hilt (a positive turn about DIR); -1 the other way. */
const twistAt = (t: number, sign: number) => sign * Math.PI / 2 * THREE.MathUtils.smoothstep(t, TWIST_FROM, TWIST_TO);
const edgeAt = (t: number, sign = 1) => EDGE0.clone().addScaledVector(DIR, -EDGE0.dot(DIR)).normalize().applyAxisAngle(DIR, twistAt(t, sign));
const twistScene = (turns: boolean): ExecScene => ({
  ...katanaRise, left: [], right: [], cuts: [], cues: [], victim: [],
  turns: turns ? [{ from: TWIST_FROM, to: TWIST_TO }] : [],
  props: [{ t: 0, prop: 'katana', hand: 'R', show: true, socket: 'gripRrev' }],
  length: 1, killAt: 0.9, drawAt: 0.95,
  hooks: { frame: (api, t) => api.katana.pose(GUARD.clone(), DIR.clone(), edgeAt(t), 'reversePommel') },
});

describe.runIf(!asked)('the left palm slides round the pommel in a turns window', () => {
  it('a 90 degree clockwise twist: the left wrist stays within 2 degrees, the palm on the pommel within 1 cm', () => {
    const hands = realHands();
    const run = (slide: boolean, sign = 1) => {
      hands.own(true);
      hands.setProp('katana', 'R', true, 'gripRrev');
      let start = NaN, drift = 0, worst = 0, off = 0;
      for (let i = 0; i <= 100; i++) {
        const t = i / 100;
        hands.slideOnEnds(slide && t >= TWIST_FROM && t <= TWIST_TO);
        poseKatana(hands, GUARD, DIR, edgeAt(t, sign), 'reversePommel');
        hands.solve(t);
        const w = wristOf(hands, 'L');
        if (t <= TWIST_FROM) start = w;
        else if (t <= TWIST_TO) {
          drift = Math.max(drift, Math.abs(w - start));
          worst = Math.max(worst, w);
        }
        // The palm against the pommel's own (rigid) palm point.
        const s = hands.prop('katana').sockets.pommelL!;
        s.updateWorldMatrix(true, false);
        const q = s.getWorldQuaternion(new THREE.Quaternion());
        const pommel = palmOf(new THREE.Vector3().setFromMatrixPosition(s.matrixWorld), q, new THREE.Vector3());
        off = Math.max(off, palmOf(hands.L.position, hands.L.quaternion, new THREE.Vector3()).distanceTo(pommel));
      }
      hands.own(false);
      return { start, drift, worst, off };
    };
    const rigid = run(false);
    const slid = run(true);
    console.log(`left wrist through the 90 degree twist: rigid ${rigid.start.toFixed(1)} -> worst ${rigid.worst.toFixed(1)} (drift ${rigid.drift.toFixed(1)}); sliding ${slid.start.toFixed(1)} -> worst ${slid.worst.toFixed(1)} (drift ${slid.drift.toFixed(2)}); palm off the pommel ${(slid.off * 100).toFixed(2)} cm`);
    expect(slid.start).toBeCloseTo(rigid.start, 6);
    expect(slid.drift).toBeLessThanOrEqual(2);
    expect(slid.off).toBeLessThanOrEqual(0.01);
    // Rigid, the left wrist folds past any limit (it reaches about 134 degrees).
    expect(rigid.worst).toBeGreaterThan(90);
    // The other way round slides as well.
    const back = run(true, -1);
    expect(back.drift).toBeLessThanOrEqual(2);
    expect(back.off).toBeLessThanOrEqual(0.01);
  });

  it('the arm check plays it as the game does: only inside the window, only with the window', () => {
    const left = (r: ReturnType<typeof armCheck>, a: number, b: number) => r.rows.filter(x => x.t >= a && x.t <= b && x.L.shown).map(x => x.L.wrist);
    const withTurns = armCheck(twistScene(true), 'stand');
    const without = armCheck(twistScene(false), 'stand');
    const start = left(withTurns, TWIST_FROM - 0.01, TWIST_FROM)[0]!;
    console.log(`arm check, left wrist in the twist: without the window up to ${Math.max(...left(without, TWIST_FROM, TWIST_TO)).toFixed(1)}, with it ${Math.min(...left(withTurns, TWIST_FROM, TWIST_TO)).toFixed(1)} to ${Math.max(...left(withTurns, TWIST_FROM, TWIST_TO)).toFixed(1)} (start ${start.toFixed(1)})`);
    for (const w of left(withTurns, TWIST_FROM, TWIST_TO)) expect(Math.abs(w - start)).toBeLessThanOrEqual(2);
    // Before the window the two are the same frame for frame.
    expect(left(withTurns, 0, TWIST_FROM - 0.01)).toEqual(left(without, 0, TWIST_FROM - 0.01));
  });
});
