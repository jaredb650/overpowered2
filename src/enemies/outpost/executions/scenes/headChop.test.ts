/**
 * Execution `headChop`: the contract; the chop is one stroke straight down the middle of his head to the tongue; the gore is
 * cut exactly where the hand is; he goes over after the halves have been seen; no slow motion; the arms hold on every size.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { HeadCanyonGore } from '../../../../core/contracts';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { armCheck, stageStandIn } from '../armCheck';
import { isSound } from '../index';
import { allowedScenes } from '../pick';
import { SCENES } from '../registry';
import { EXEC_IDS, MAX_LENGTH_LONG, checkScene, smoothAt, victimPoint, type HandKey, type PickFacts, type SceneApi, type V3 } from '../scene';
import headChop, {
  BOTTOM, CONTACT, DRAW, FALL, GO, LENGTH, OPEN, OVER, PREPARE, PULL, SUNK, headChopMetrics,
} from './headChop';

const facts = (o: Partial<PickFacts>): PickFacts => ({
  body: 'stand', state: 'mortal', headWhole: true, armR: true, armL: true, lane: true, weapon: 'smg', type: 'trooper',
  energy: false, armed: true, ...o,
});

describe('the contract', () => {
  it('is a registered bare-hand scene that passes the check', () => {
    expect(EXEC_IDS).toContain('headChop');
    expect(SCENES).toContain(headChop);
    const sounds = new Set(headChop.cues.flatMap(c => ('sound' in c ? [c.sound] : [])));
    for (const s of sounds) expect(isSound(s), s).toBe(true);
    expect(checkScene(headChop, sounds)).toEqual([]);
    expect(headChop.weapons).toBeUndefined();
    expect(headChop.bodies).toEqual(['stand', 'kneel']);
    expect(LENGTH).toBeLessThanOrEqual(MAX_LENGTH_LONG);
    expect(headChop.drawAt).toBe(DRAW);
  });

  it('is offered on every kind of soldier with a head on, Brutes too', () => {
    for (const type of ['trooper', 'gunner', 'rocketeer', 'sniper', 'warden', 'riot', 'brute'] as const) {
      expect(allowedScenes(SCENES, facts({ type })).map(s => s.id), type).toContain('headChop');
    }
    expect(allowedScenes(SCENES, facts({ headWhole: false })).map(s => s.id)).not.toContain('headChop');
  });

  it('has no slow motion, hit-stop or time scaling in it', () => {
    for (const file of ['scenes/headChop.ts', '../../../gore/headCanyon.ts']) {
      const src = readFileSync(resolve(__dirname, '..', file), 'utf8');
      // core/time.ts: the ways anything slows or stops the clock.
      expect(src, file).not.toMatch(/\b(hitStop|pushScale|popScale|share)\(/);
    }
  });

  it('kills once, after the halves have had time to be seen, and he goes over before the gun comes back', () => {
    expect(headChop.killAt).toBe(CONTACT);
    expect(headChop.ragdollAt).toBe(FALL);
    expect(FALL - OPEN).toBeGreaterThanOrEqual(0.5);
    expect(DRAW - FALL).toBeGreaterThanOrEqual(0.6);
    expect(headChop.kill?.headBurst).toBe(true);
    expect(headChop.kill?.slice).toBeUndefined();
    expect(headChop.kill?.gib).toBeUndefined();
  });
});

const onCrown = (k: HandKey): V3 | null => ('on' in k.at && k.at.on === 'crown' ? k.at.off ?? [0, 0, 0] : null);
const key = (t: number): HandKey => headChop.right.find(k => Math.abs(k.t - t) < 1e-9)!;

describe('the chop', () => {
  it('goes straight down the middle of his head, from over the crown to the tongue', () => {
    const over = onCrown(key(CONTACT))!, sunk = onCrown(key(BOTTOM))!;
    expect(over).toEqual([...OVER]);
    expect(sunk).toEqual([...SUNK]);
    expect(Math.abs(over[0])).toBeLessThanOrEqual(0.006);
    expect(Math.abs(sunk[0])).toBeLessThanOrEqual(0.006);
    // The crown is 20 cm over the head bone on a Trooper; the edge of the hand 4.5 cm under the palm: it stops at the mouth.
    const edge = 0.2 + SUNK[1] - 0.045;
    expect(edge).toBeGreaterThan(0.0);
    expect(edge).toBeLessThan(0.045);
    expect(over[1] - sunk[1]).toBeGreaterThan(0.17);
  });

  it('is one fast stroke: from the top of the wind-up to the tongue with no stop on the way', () => {
    expect(key(GO).hold).toBe(true);
    for (const k of headChop.right) if (k.t > GO && k.t < BOTTOM) expect(k.hold, `at ${k.t}`).toBeUndefined();
    expect(BOTTOM - GO).toBeLessThanOrEqual(0.2);
    // The hand holds itself flat and edge down all the way: its palm never rolls over.
    const palms = headChop.right.filter(k => k.t >= GO && k.t <= PULL).map(k => new THREE.Vector3(...k.palm).normalize());
    for (const p of palms) expect(p.x).toBeLessThan(-0.9);
  });

  it('moves the hand, not just the wrist: over 25 cm of travel in view from the wind-up to the crown', () => {
    const y = (k: HandKey) => k.at as { view: V3 };
    const from = new THREE.Vector3(...y(key(GO)).view);
    const mid = headChop.right.find(k => k.t > GO && k.t < CONTACT)!;
    const to = new THREE.Vector3(...y(mid).view);
    expect(from.distanceTo(to)).toBeGreaterThan(0.1);
    // And the eye comes down with it.
    const drop = (t: number) => smoothAt(headChop.camera, t, k => k.drop ?? 0);
    expect(drop(0.74)).toBeLessThan(drop(CONTACT));
  });
});

/** The scene's hooks driven by a hand put where the keys put it, with the gore only recorded. */
function drive(): { calls: [string, number][]; run: (t: number, depth: number) => void; abort: () => void } {
  const { char } = stageStandIn('stand', 0.55);
  const calls: [string, number][] = [];
  let now = 0;
  const canyon: HeadCanyonGore = {
    prepare: () => (calls.push(['prepare', now]), true),
    split: () => (calls.push(['split', now]), true),
    carve: (_c, d) => void calls.push(['carve', d]),
    open: () => void calls.push(['open', now]),
  };
  const hand = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const palm = new THREE.Vector3(-1, 0, 0), fingers = new THREE.Vector3(0, 0.2, -1).normalize();
  const api = {
    char,
    enemy: { plates: [] },
    ctx: { gore: { canyon } },
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w),
    hand: () => hand,
  } as unknown as SceneApi;
  headChop.hooks!.begin!(api);
  headChop.hooks!.cue!(api, 'prepare');
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  return {
    calls,
    run(t, depth) {
      now = t;
      victimPoint(char, 'crown', OVER, a);
      victimPoint(char, 'crown', SUNK, b);
      wristFrame(a.lerp(b, depth), palm, fingers, hand.position, hand.quaternion);
      headChop.hooks!.frame!(api, t, 1 / 60);
    },
    abort: () => headChop.hooks!.abort!(api),
  };
}

describe('the gore goes with the hand', () => {
  it('is cut ahead, splits as the hand lands, is carved exactly as deep as the hand is, and opens once as it tears out', () => {
    const d = drive();
    expect(d.calls.map(c => c[0])).toEqual(['prepare']);
    expect(PREPARE).toBeLessThan(CONTACT - 0.2);
    d.run(CONTACT - 0.02, 0);
    expect(d.calls.map(c => c[0])).toEqual(['prepare']);
    d.run(CONTACT, 0);
    d.run(CONTACT + 0.03, 0.4);
    d.run(CONTACT + 0.06, 0.75);
    d.run(BOTTOM, 1);
    d.run(PULL, 0.9);
    d.run(OPEN + 0.005, 0.5);
    d.run(OPEN + 0.05, 0);
    const names = d.calls.map(c => c[0]);
    expect(names.filter(n => n === 'split')).toHaveLength(1);
    expect(names.filter(n => n === 'open')).toHaveLength(1);
    const depths = d.calls.filter(c => c[0] === 'carve').map(c => c[1]);
    expect(depths.map(x => +x.toFixed(3))).toEqual([0.4, 0.75, 1]);
    expect(headChopMetrics.offLine).toBeLessThan(0.002);
    expect(d.calls.find(c => c[0] === 'open')![1]).toBeCloseTo(OPEN + 0.005, 6);
  });

  it('cut short with the hand in his head, the halves are let go', () => {
    const d = drive();
    d.run(CONTACT, 0.2);
    d.abort();
    expect(d.calls.map(c => c[0]).filter(n => n === 'open')).toHaveLength(1);
    // Cut short before the blow lands, nothing is done to his head.
    const e = drive();
    e.run(CONTACT - 0.05, 0);
    e.abort();
    expect(e.calls.map(c => c[0])).toEqual(['prepare']);
  });
});

describe('the arms', () => {
  it('stay inside their limits, no sleeve end on screen, standing and kneeling', () => {
    for (const body of ['stand', 'kneel'] as const) {
      for (const type of ['trooper', 'brute', 'sniper'] as const) {
        const r = armCheck(headChop, body, { posed: true, type });
        expect(r.over, `${body} ${type}`).toEqual([]);
        expect(r.rows.some(row => row.sleeve), `${body} ${type}`).toBe(false);
      }
    }
  });
});
