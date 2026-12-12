import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CLAYMORE_SWING_PEAK } from '../../../../weapons/melee/data';
import { armCheck, armText, LIES } from '../armCheck';
import { isSound } from '../index';
import { allowedScenes, pickScene } from '../pick';
import { SCENES } from '../registry';
import { checkScene, CLAYMORE_IDS, type ExecScene, type PickFacts, type VictimPoint } from '../scene';
import { claymoreScenes } from './claymore';

const facts: PickFacts = {
  body: 'stand', state: 'mortal', headWhole: true, armR: true, armL: true, lane: true, weapon: 'greatsword', type: 'trooper',
};

describe('Claymore execution selection', () => {
  it('draws from its own set without repeating and leaves other weapons alone', () => {
    expect(claymoreScenes.map(s => s.id)).toEqual(CLAYMORE_IDS);
    const sounds = { has: isSound } as ReadonlySet<string>;
    for (const scene of claymoreScenes) expect(checkScene(scene, sounds)).toEqual([]);
    for (const body of ['stand', 'kneel', 'floor', 'downed'] as const) {
      const f = { ...facts, body };
      const pool = allowedScenes(SCENES, f);
      const ids = allowedScenes(claymoreScenes, f).map(s => s.id);
      expect(ids).toHaveLength(body === 'stand' || body === 'kneel' ? 6 : 2);
      expect(allowedScenes(claymoreScenes, { ...f, weapon: 'sword' })).toEqual([]);
      for (const [i, id] of ids.entries()) {
        const roll = (i + 0.5) / ids.length;
        expect(pickScene(pool, f, [], null, roll)?.id).toBe(id);
        expect(pickScene(pool, f, [id], null, roll)?.id).not.toBe(id);
      }
    }
  });

  it('skips moves requiring missing limbs and keeps a grounded option without a head', () => {
    const ids = (f: Partial<PickFacts>) => allowedScenes(claymoreScenes, { ...facts, ...f }).map(s => s.id);
    expect(ids({ armR: false })).not.toContain('claymoreReaper');
    expect(ids({ armR: false })).not.toContain('claymoreMillwheel');
    expect(ids({ armL: false })).not.toContain('claymoreMillwheel');
    expect(ids({ headWhole: false })).not.toContain('claymoreBreaker');
    expect(ids({ headWhole: false })).not.toContain('claymoreReaper');
    expect(ids({ body: 'downed', headWhole: false })).toEqual(['claymoreStake']);
  });
});

// Targets before the killing stroke, in order. Its own target comes from the kill spec.
const openingHits: Partial<Record<ExecScene['id'], VictimPoint[]>> = {
  claymoreReaper: ['shoulderL'], claymoreSaltire: ['core'], claymoreBreaker: ['head'],
  claymoreMillwheel: ['shoulderR', 'shoulderL'],
};

describe('Claymore execution sound', () => {
  for (const scene of claymoreScenes) {
    it(`${scene.id} peaks just before each blow and layers the hit at contact`, () => {
      const sounds = scene.cues.filter(c => 'sound' in c);
      const swings = sounds.filter(c => Object.hasOwn(CLAYMORE_SWING_PEAK, c.sound));
      const hits = scene.cues.filter(c => 'call' in c && c.call !== 'prepare' && c.t <= scene.killAt);
      expect(swings).toHaveLength(hits.length);
      for (const [i, { t }] of hits.entries()) {
        const swing = swings[i]!;
        expect(swing.at).toBe('player');
        expect(swing.volume ?? 1).toBeGreaterThan(1);
        const peak = CLAYMORE_SWING_PEAK[swing.sound as keyof typeof CLAYMORE_SWING_PEAK];
        const lead = t - (swing.t + peak / (swing.pitch ?? 1));
        expect(lead).toBeGreaterThan(0.015);
        expect(lead).toBeLessThan(0.05);

        const layers = sounds.filter(c => c.t === t);
        expect(layers.filter(c => c.sound === 'stomp_sub' && c.at === 'player')).toHaveLength(1);
        const contact = layers.filter(c => c.sound.startsWith('claymore_'));
        expect(contact).toHaveLength(1);
        expect(contact[0]!.at).toBe(openingHits[scene.id]?.[i] ?? scene.kill!.at);
        expect(contact[0]!.volume ?? 1).toBeGreaterThan(1);
      }
    });
  }
});

describe('Claymore choreography on the two-hand rig', () => {
  for (const scene of claymoreScenes) for (const body of scene.bodies) {
    it(`${scene.id} on ${body} keeps both hands on the hilt and leads with the striking surface`, () => {
      for (const lie of body === 'downed' ? LIES : [undefined]) {
        for (const [type, dt] of [['trooper', 1 / 120], ['brute', 1 / 30], ['trooper', 1 / 24], ['brute', 1 / 80]] as const) {
          const r = armCheck(scene, body, { posed: true, type, dt, lie });
          expect(r.notes).toEqual([]);
          expect(r.over, armText(r)).toEqual([]);
          expect(r.cuts).toHaveLength(scene.cuts!.length);
          for (const cut of r.cuts) {
            const rows = r.rows.filter(row => row.t >= cut.from && row.t <= cut.to);
            expect(rows.every(row => row.R.shown && row.L.shown && row.prop?.id === 'claymore')).toBe(true);
            expect(cut.tip).toBeGreaterThan(cut.kind === 'point' ? 0.37 : 1);
            expect(cut.lead).toBeLessThanOrEqual(15);
          }
          expect(r.rows.some(row => row.t >= scene.drawAt && row.prop)).toBe(false);
        }
      }
    });

    it(`${scene.id} moves fast through each ${body} contact without snapping between swings`, () => {
      const hits = scene.cues.filter(c => 'call' in c && c.call !== 'prepare' && c.t <= scene.killAt);
      const targets = [...(openingHits[scene.id] ?? []), scene.kill!.at];
      expect(hits).toHaveLength(targets.length);
      expect(hits.at(-1)!.t).toBe(scene.killAt);

      for (const type of ['trooper', 'brute'] as const) {
        // Sample in 5 ms steps to hit every authored contact time exactly. Measure the actual prop sockets.
        const gaps: number[] = [];
        const tips: THREE.Vector3[] = [];
        const previous = new THREE.Quaternion(), q = new THREE.Quaternion(), blade = new THREE.Line3();
        let visible = false, turn = 0;
        const hooks: ExecScene['hooks'] = {
          ...scene.hooks,
          frame(api, t, dt) {
            scene.hooks!.frame!(api, t, dt);
            if (t < scene.props[0]!.t || t >= scene.props[1]!.t) return;
            api.katana.flightGrip('guard', blade.start, q);
            if (visible) turn = Math.max(turn, previous.angleTo(q));
            previous.copy(q);
            visible = true;
            api.katana.flightGrip('tip', blade.end, q);
            tips[Math.round(t * 200)] = blade.end.clone();
            const i = hits.findIndex(c => Math.abs(c.t - t) < 1e-6);
            if (i < 0) return;
            const point = new THREE.Vector3();
            if (scene.id === 'claymoreStake') api.topOf('core', point);
            else api.point(targets[i]!, point);
            api.toView(point, point);
            gaps.push(blade.closestPointToPoint(point, true, new THREE.Vector3()).distanceTo(point));
          },
        };
        const r = armCheck({ ...scene, hooks }, body, { posed: true, type, dt: 0.005 });
        expect(r.notes).toEqual([]);
        expect(gaps).toHaveLength(hits.length);
        expect(Math.max(...gaps), type).toBeLessThan(0.05);
        expect(gaps.at(-1), type).toBeLessThan(0.015);
        // View-space metres per second on either side of contact. A camera that tracks the blade
        // too closely can hide the entire strike. Only the helmet and ground should stop it early.
        for (const [i, hit] of hits.entries()) {
          const cut = scene.cuts![i]!;
          const frame = Math.round(hit.t * 200);
          const before = tips[frame]!.distanceTo(tips[frame - 3]!) / 0.015;
          const after = tips[frame]!.distanceTo(tips[frame + 3]!) / 0.015;
          expect(before, `${type} into hit ${i + 1}`).toBeGreaterThan(cut.thrust ? 5 : 26);
          if (!cut.flat && scene.id !== 'claymoreAnvil') {
            expect(after, `${type} through hit ${i + 1}`).toBeGreaterThan(cut.thrust ? 5 : 26);
          }
        }
        // Include the carries between hits. A flip to the opposite interpolation path would snap the steel.
        expect(turn, type).toBeLessThan(0.15);
      }
    });
  }
});
