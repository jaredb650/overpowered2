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
import { EXEC_IDS, MAX_LENGTH_LONG, bodyDir, checkScene, freeAt, smoothAt, victimPoint, type Body, type HandKey, type PickFacts, type SceneApi, type V3 } from '../scene';
import headChop, {
  APEX, BOTTOM, CLEAR, CONTACT, DRAW, FALL, GO, LENGTH, OPEN, OVER, PREPARE, PULL, RELEASE, STRIKE_POWER, SUNK, headChopMetrics,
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
    expect(BOTTOM - GO).toBeLessThanOrEqual(0.11);
    // The hand holds itself flat and edge down all the way: its palm never rolls over.
    const palms = headChop.right.filter(k => k.t >= GO && k.t <= PULL).map(k => new THREE.Vector3(...k.palm).normalize());
    for (const p of palms) expect(p.x).toBeLessThan(-0.9);
  });

  it('is the scene\'s own stroke from the top of the wind-up to the crown, with the track\'s keys only at its two ends', () => {
    expect(key(GO).at).toEqual({ view: [...APEX] });
    expect(headChop.right.filter(k => k.t > GO && k.t < CONTACT)).toEqual([]);
    expect(STRIKE_POWER).toBeGreaterThan(2);
    // And the eye comes down with it.
    const drop = (t: number) => smoothAt(headChop.camera, t, k => k.drop ?? 0);
    expect(drop(0.74)).toBeLessThan(drop(CONTACT));
  });
});

/** The palm in view space (metres: x right, y up, -z ahead) from an arm-check row: what the picture shows. */
function palmTrack(body: Body): { t: number; v: THREE.Vector3; screenY: number }[] {
  const tan = Math.tan(THREE.MathUtils.degToRad(headChop.fov! / 2));
  return armCheck(headChop, body, { dt: 1 / 240, posed: true }).rows.map(r => ({
    t: r.t, screenY: r.R.y, v: new THREE.Vector3(r.R.x * r.R.depth * tan * 1.6, r.R.y * r.R.depth * tan, -r.R.depth),
  }));
}

/**
 * The first chop (commit a92b2e177), measured with `palmTrack` before the owner's note of 2026-12-10, "raise its hand way
 * higher and bring down more forcefully, it does not feel violent enough": the palm topped out 17 cm over the eye line (22
 * degrees up, 70 % of the way to the top of the picture), then moved in from the side: 4 cm down to the crown in 0.032 s, 16
 * cm of path, and hit at 3.5 m/s.
 */
const BEFORE = {
  stand: { aboveEye: 0.17, elevation: 22.1, screenY: 0.7, drop: 0.038, seconds: 0.032, path: 0.156, peak: 6.45, hit: 3.51 },
  kneel: { aboveEye: 0.17, elevation: 22.1, screenY: 0.7, drop: 0.042, seconds: 0.032, path: 0.17, peak: 7.1, hit: 3.79 },
} as const;

describe('the chop is higher and harder than it was (owner, 2026-12-10)', () => {
  for (const body of ['stand', 'kneel'] as const) {
    const was = BEFORE[body];
    const track = palmTrack(body);
    const at = (t: number) => track.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
    const speed = (t0: number, t1: number) => at(t0).v.distanceTo(at(t1).v) / (at(t1).t - at(t0).t);
    let top = track[0]!;
    for (const q of track) if (q.t <= CONTACT && q.v.y > top.v.y) top = q;
    const hit = at(CONTACT);

    it(`${body}: the hand goes up three times as high, out of the top of the picture`, () => {
      expect(top.v.y).toBeGreaterThanOrEqual(0.5);
      expect(top.v.y).toBeGreaterThanOrEqual(3 * was.aboveEye);
      expect(THREE.MathUtils.radToDeg(Math.atan2(top.v.y, -top.v.z))).toBeGreaterThanOrEqual(55);
      expect(top.screenY).toBeGreaterThan(1.5);
      expect(top.screenY).toBeGreaterThan(2 * was.screenY);
      // Held a moment at the top before it comes down.
      expect(Math.abs(at(GO).v.y - top.v.y)).toBeLessThan(0.03);
    });

    it(`${body}: it falls from there to his crown, 10 times as far as it did, nearly straight down`, () => {
      const drop = top.v.y - hit.v.y;
      expect(drop).toBeGreaterThanOrEqual(0.4);
      expect(drop).toBeGreaterThanOrEqual(10 * was.drop);
      let path = 0;
      for (let i = track.indexOf(top) + 1; i <= track.indexOf(hit); i++) path += track[i]!.v.distanceTo(track[i - 1]!.v);
      expect(path).toBeGreaterThanOrEqual(2.5 * was.path);
      expect(drop / path).toBeGreaterThan(0.9);
      // It never rises on the way down.
      let y = top.v.y;
      for (const q of track) if (q.t >= top.t && q.t <= CONTACT) {
        expect(q.v.y).toBeLessThanOrEqual(y + 1e-3);
        y = q.v.y;
      }
    });

    it(`${body}: it hits at over 15 m/s and is fastest at contact`, () => {
      const atHit = speed(CONTACT - 0.0125, CONTACT);
      expect(atHit).toBeGreaterThan(15);
      expect(atHit).toBeGreaterThanOrEqual(3 * was.hit);
      let peak = 0;
      for (let t = GO; t <= CONTACT; t += 1 / 240) peak = Math.max(peak, speed(t - 1 / 120, t));
      expect(peak).toBeGreaterThanOrEqual(12);
      expect(peak).toBeGreaterThanOrEqual(1.8 * was.peak);
      // Each sampled stretch of the downswing is faster than the one before it.
      expect(speed(CONTACT - 0.025, CONTACT - 0.0125)).toBeGreaterThan(speed(CONTACT - 0.05, CONTACT - 0.0375));
      expect(atHit).toBeGreaterThan(speed(CONTACT - 0.025, CONTACT - 0.0125));
    });

    it(`${body}: the flat hand slides down and right without rising again on screen`, () => {
      const bottom = at(BOTTOM), pull = at(PULL), clear = at(CLEAR);
      for (const q of track) if (q.t > BOTTOM && q.t <= RELEASE) {
        expect(q.v.distanceTo(bottom.v), `hold at ${q.t}`).toBeLessThan(0.012);
      }
      expect(pull.v.z - bottom.v.z).toBeGreaterThan(0.025);
      expect(pull.v.y).toBeLessThan(bottom.v.y - 0.015);
      expect(clear.v.x - bottom.v.x).toBeGreaterThan(0.25);
      expect(clear.screenY).toBeLessThan(-1);
      let lowest = hit.screenY;
      for (const q of track) if (q.t >= CONTACT && q.t <= CLEAR) {
        expect(q.screenY, `at ${q.t}`).toBeLessThanOrEqual(lowest + 0.005);
        lowest = Math.min(lowest, q.screenY);
      }
      for (const k of headChop.right) if (k.t >= CONTACT && k.t <= CLEAR) {
        expect(k.pose).toEqual(key(CONTACT).pose);
        if (k.t > RELEASE) expect(k.hold).toBeUndefined();
      }
    });
  }

  it('lands early, stays planted through the split, then pulls clear quickly', () => {
    expect(CONTACT).toBeLessThanOrEqual(0.36);
    expect(CONTACT - GO).toBeLessThanOrEqual(0.06);
    expect(BOTTOM - CONTACT).toBeLessThanOrEqual(0.06);
    expect(RELEASE - BOTTOM).toBeGreaterThanOrEqual(0.06);
    expect(RELEASE - BOTTOM).toBeLessThanOrEqual(0.09);
    expect(onCrown(key(RELEASE))).toEqual(SUNK);
    expect(BOTTOM).toBeLessThan(OPEN);
    expect(OPEN).toBeLessThan(RELEASE);
    expect(RELEASE).toBeLessThan(PULL);
    expect(CLEAR - RELEASE).toBeLessThanOrEqual(0.17);
  });

  it('layers a sharp crack at contact, a snap at full depth and a lower crack during the hold', () => {
    const sounds = headChop.cues.filter(c => 'sound' in c);
    const cracks = sounds.filter(c => c.sound === 'bone_crack');
    expect(cracks.map(c => c.t)).toEqual([CONTACT, OPEN]);
    expect(cracks[0]!.pitch).toBeGreaterThan(cracks[1]!.pitch!);
    expect(sounds).toContainEqual(expect.objectContaining({ t: CONTACT, sound: 'exec_spear_upper_break' }));
    expect(sounds).toContainEqual(expect.objectContaining({ t: BOTTOM, sound: 'bone_snap' }));
  });

  it('holds the bearing through impact and tilts down smoothly without camera impulses', () => {
    expect(headChop.cues.filter(c => 'shake' in c || 'kick' in c || 'fov' in c)).toEqual([]);
    let pitch = smoothAt(headChop.camera, GO, k => k.pitch ?? 0);
    for (let t = GO; t <= FALL; t += 1 / 120) {
      expect(freeAt(headChop, t)).toBeCloseTo(1);
      expect(smoothAt(headChop.camera, t, k => k.yaw ?? 0)).toBe(0);
      const next = smoothAt(headChop.camera, t, k => k.pitch ?? 0);
      expect(next).toBeLessThanOrEqual(pitch + 1e-6);
      expect(pitch - next).toBeLessThan(0.03);
      pitch = next;
    }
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
  const camera = new THREE.PerspectiveCamera(60, 1.6), viewCamera = new THREE.PerspectiveCamera(60, 1.6);
  camera.updateMatrixWorld(true);
  viewCamera.updateMatrixWorld(true);
  const api = {
    char,
    enemy: { plates: [] },
    ctx: { gore: { canyon }, render: { camera, viewCamera } },
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w),
    bodyDir: (d: V3, out: THREE.Vector3) => bodyDir(char.root.rotation.y, d, out),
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
  it('is cut ahead, splits as the hand lands, is carved exactly as deep as the hand is, and opens once while the hand is planted', () => {
    const d = drive();
    expect(d.calls.map(c => c[0])).toEqual(['prepare']);
    expect(PREPARE).toBeLessThan(CONTACT - 0.2);
    d.run(CONTACT - 0.02, 0);
    expect(d.calls.map(c => c[0])).toEqual(['prepare']);
    d.run(CONTACT, 0);
    d.run(CONTACT + 0.01, 0.4);
    d.run(CONTACT + 0.03, 0.75);
    d.run(BOTTOM, 1);
    d.run(OPEN + 0.005, 1);
    d.run(RELEASE, 1);
    d.run(PULL, 0.5);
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
