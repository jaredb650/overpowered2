import { Line3, Mesh, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HumanoidBone } from '../../../../characters/rig';
import { Legs } from '../../../../weapons/viewmodels/legs';
import { furrowDef } from '../../../../weapons/viewmodels/models/furrow';
import { executionFurrow } from '../../../../weapons/viewmodels/models/furrowFinish';
import { armCheck, armText, LIES, realHands } from '../armCheck';
import { allowedScenes, pickScene } from '../pick';
import { SCENES } from '../registry';
import { FURROW_IDS, type ExecScene, type PickFacts } from '../scene';
import { furrowScenes } from './furrow';

const fitted: PickFacts = {
  body: 'stand', state: 'mortal', headWhole: true, armR: true, armL: true, lane: true,
  weapon: 'furrow', type: 'trooper', bayonet: true,
};
const long = new Set(['furrowBayonet', 'furrowScope', 'furrowLong'] as const);

describe('Furrow execution selection', () => {
  it('owns the prompt in either stance only with a bayonet, and avoids the last move', () => {
    expect(furrowScenes.map(s => s.id)).toEqual(FURROW_IDS);
    for (const body of ['stand', 'kneel', 'floor', 'downed'] as const) {
      const f = { ...fitted, body };
      const pool = allowedScenes(SCENES, f);
      const ids = allowedScenes(furrowScenes, f).map(s => s.id);
      expect(ids).toHaveLength(body === 'stand' || body === 'kneel' ? 7 : 2);
      expect(allowedScenes(furrowScenes, { ...f, bayonet: false })).toEqual([]);
      expect(allowedScenes(furrowScenes, { ...f, weapon: 'sword' })).toEqual([]);
      for (const [i, id] of ids.entries()) {
        const roll = (i + 0.5) / ids.length;
        expect(pickScene(pool, f, [], null, roll)?.id).toBe(id);
        expect(pickScene(pool, f, [id], null, roll)?.id).not.toBe(id);
      }
    }
  });

  it('keeps the stock animation for the plain rifle and skips unavailable targets', () => {
    for (const bayonet of [true, false]) {
      const f: PickFacts = { ...fitted, body: 'fours', bayonet };
      const pool = allowedScenes(SCENES, f);
      expect(pickScene(pool, f, [])?.id).toBe(bayonet ? 'furrowFours' : 'foursStock');
    }
    const missing = { ...fitted, headWhole: false };
    expect(allowedScenes(furrowScenes, missing).map(s => s.id)).toEqual([
      'furrowRam', 'furrowLift', 'furrowCrosscut', 'furrowTriple',
    ]);
    expect(allowedScenes(furrowScenes, { ...missing, body: 'downed' }).map(s => s.id)).toEqual(['furrowPin']);
  });
});

describe('Furrow execution motion', () => {
  it('shares geometry without moving the equipped rifle or putting the execution shader on it', () => {
    const { kit } = realHands();
    const equipped = furrowDef(kit);
    const live = equipped.model;
    live.parts.bladeSupport!.rotation.z = 0.75;
    live.parts.scope!.visible = false;
    const prop = executionFurrow(kit, equipped);
    prop.prepare(long);
    const copy = prop.model;
    const src = live.parts.bayonet!.children.find(o => o instanceof Mesh)!;
    const blade = copy.parts.bayonet!.children.find(o => o instanceof Mesh)!;
    expect(blade.geometry).toBe(src.geometry);
    expect(blade.material).not.toBe(src.material);
    expect(copy.parts.scope!.visible).toBe(true);
    expect(live.parts.scope!.visible).toBe(false);
    expect(copy.parts.bayonet!.position.z).toBeCloseTo(-0.16);
    expect(live.parts.bayonet!.position.z).toBe(0);
    expect(copy.sockets.gripLBlade!.parent).toBe(copy.parts.bladeSupport);
    expect(copy.parts.bladeSupport!.rotation.z).toBeCloseTo(0);
    expect(live.parts.bladeSupport!.rotation.z).toBe(0.75);
    expect(live.sockets.tip).toBeUndefined();
  });

  it('clips the embedded length on either model, then resets the material for the next scene', () => {
    const hands = realHands();
    for (const mods of [long, undefined]) {
      const prop = hands.fitFurrow(mods);
      expect(prop.reach).toBeCloseTo(mods ? 1.335 : 1.175);
      expect(prop.depth).toBe(0);
      expect(prop.blood).toBe(0);
      expect(prop.clip.toArray()).toEqual([0, 0, 0, 1]);
      prop.depth = 0.21;
      prop.blood = 1;
      prop.update();
      const tip = prop.model.sockets.tip!;
      const point = new Vector3();
      const distance = (z: number) => {
        point.set(0, 0, z).applyMatrix4(tip.matrixWorld);
        const { x, y, z: nz, w } = prop.clip;
        return point.x * x + point.y * y + point.z * nz + w;
      };
      expect(distance(0)).toBeCloseTo(-0.21);
      expect(distance(0.21)).toBeCloseTo(0);
      expect(distance(0.4)).toBeGreaterThan(0);
      prop.depth = 0;
      prop.update();
      expect(prop.clip.toArray()).toEqual([0, 0, 0, 1]);
    }
  });

  for (const body of ['stand', 'kneel'] as const) {
    it('rolls Corkscrew and the head together without swinging the rifle out on ' + body, () => {
      const scene = furrowScenes.find(s => s.id === 'furrowTwist')!;
      const hands = realHands();
      for (const type of ['trooper', 'brute'] as const) {
        const tip = new Vector3(), line = new Vector3(), start = new Vector3(), prev = new Vector3();
        const grip = new Quaternion(), face = new Quaternion(), initial = new Quaternion(), upright = new Quaternion();
        let roll = 0, turn = 0, swing = 0, jump = 0;
        const hooks: ExecScene['hooks'] = {
          ...scene.hooks,
          frame(api, t, dt) {
            scene.hooks!.frame!(api, t, dt);
            if (t < 0.71 || t > scene.killAt) return;
            hands.propSocketWorld('furrow', 'tip', tip, grip);
            const camera = api.ctx.render.camera;
            grip.premultiply(camera.quaternion);
            line.set(0, 0, -1).applyQuaternion(grip);
            tip.applyMatrix4(camera.matrixWorld);
            api.char.bones[HumanoidBone.head]!.getWorldQuaternion(face);
            if (t < 0.72) {
              initial.copy(grip);
              upright.copy(face);
              start.copy(line);
            } else {
              roll = Math.max(roll, initial.angleTo(grip));
              turn = Math.max(turn, upright.angleTo(face));
              swing = Math.max(swing, start.angleTo(line));
              jump = Math.max(jump, tip.distanceTo(prev));
            }
            prev.copy(tip);
          },
        };
        const r = armCheck({ ...scene, hooks }, body, { type, posed: true, dt: 0.005, mods: long });
        expect(r.notes).toEqual([]);
        expect(roll).toBeGreaterThan(1.45);
        expect(turn).toBeGreaterThan(0.7);
        expect(swing).toBeLessThan(0.01);
        expect(jump).toBeLessThan(0.015);
      }
    });

    it('plants the boot on the release frame of Battering Ram on ' + body, () => {
      const scene = furrowScenes.find(s => s.id === 'furrowRam')!;
      const legs = new Legs(realHands().kit);
      const out = { hip: new Vector3(), knee: new Vector3(), ankle: new Vector3(), sole: new Vector3() };
      const point = new Vector3();
      for (const type of ['trooper', 'brute'] as const) {
        let gap = Infinity;
        const hooks: ExecScene['hooks'] = {
          ...scene.hooks,
          begin(api) {
            scene.hooks!.begin!(api);
            api.ctx.viewmodel.poseExecLeg = (side, hip, sole, pole, toe, _, up) =>
              legs.poseExecLeg(side, hip, sole, pole, toe, out, up);
          },
          frame(api, t, dt) {
            scene.hooks!.frame!(api, t, dt);
            if (Math.abs(t - scene.killAt) < 1e-6) {
              api.toView(api.point('belly', point), point);
              gap = out.sole.distanceTo(point);
            }
          },
        };
        expect(armCheck({ ...scene, hooks }, body, { type, posed: true, dt: 0.005 }).notes).toEqual([]);
        expect(gap).toBeLessThan(0.01);
      }
    });

    it('carries Crosscut around the outside between cuts on ' + body, () => {
      const scene = furrowScenes.find(s => s.id === 'furrowCrosscut')!;
      const [first, second] = scene.cuts!;
      const hands = realHands(), tip = new Vector3(), q = new Quaternion(), prev = new Quaternion();
      const arc: Vector3[] = [];
      let fastest = 0;
      const hooks: ExecScene['hooks'] = {
        ...scene.hooks,
        frame(api, t, dt) {
          scene.hooks!.frame!(api, t, dt);
          if (t < first!.to || t > second!.from) return;
          hands.propSocketWorld('furrow', 'tip', tip, q);
          if (arc.length) fastest = Math.max(fastest, prev.angleTo(q) / dt);
          arc.push(tip.clone());
          prev.copy(q);
        },
      };
      expect(armCheck({ ...scene, hooks }, body, { posed: true, dt: 0.005 }).notes).toEqual([]);
      expect(fastest).toBeLessThan(16);
      expect(arc[0]!.y).toBeLessThan(-0.16);
      expect(arc.at(-1)!.y).toBeGreaterThan(0.2);
      expect(arc.find(p => p.y >= 0)!.x).toBeGreaterThan(0.6);
    });

    it('lands Harvest Time with the stock on the moving face on ' + body, () => {
      const scene = furrowScenes.find(s => s.id === 'furrowReap')!;
      const hands = realHands(), face = new Vector3(), butt = new Vector3(), q = new Quaternion();
      for (const type of ['trooper', 'brute'] as const) {
        const previous = new Quaternion();
        let gap = Infinity, wind = 0, fastest = 0;
        const hooks: ExecScene['hooks'] = {
          ...scene.hooks,
          frame(api, t, dt) {
            scene.hooks!.frame!(api, t, dt);
            const age = t - scene.killAt;
            if (age > -0.56 && age < 0) fastest = Math.max(fastest, previous.angleTo(hands.L.quaternion) / dt);
            previous.copy(hands.L.quaternion);
            if (Math.abs(age) > 0.14) return;
            hands.propSocketWorld('furrow', 'butt', butt, q);
            api.toView(api.point('head', face), face);
            if (Math.abs(age) < 1e-6) gap = face.distanceTo(butt);
            if (age < -0.12) wind = Math.max(wind, face.distanceTo(butt));
          },
        };
        const r = armCheck({ ...scene, hooks }, body, { type, posed: true, dt: 0.005, mods: long });
        expect(r.notes).toEqual([]);
        expect(fastest).toBeLessThan(27);
        expect(wind).toBeGreaterThan(0.28);
        expect(gap).toBeLessThan(0.01);
        expect(hands.propSocket('furrow')).toBe('gripR');
      }
    });
  }

  for (const scene of furrowScenes) for (const body of scene.bodies) {
    it(`${scene.id} on ${body} keeps both wrists on the prop through each stroke`, () => {
      for (const lie of body === 'downed' ? LIES : [undefined]) {
        for (const [type, fps, mods] of [
          ['trooper', 24, undefined], ['brute', 30, long], ['trooper', 60, long], ['brute', 120, undefined],
        ] as const) {
          const r = armCheck(scene, body, { posed: true, dt: 1 / fps, type, lie, mods });
          expect(r.notes).toEqual([]);
          expect(r.over, armText(r)).toEqual([]);
          expect(r.cuts).toHaveLength(scene.cuts!.length);
          for (const cut of r.cuts) {
            const rows = r.rows.filter(row => row.t >= cut.from && row.t <= cut.to);
            expect(rows.every(row => row.R.shown && row.L.shown && row.prop?.id === 'furrow')).toBe(true);
            expect(cut.tip).toBeGreaterThan(cut.kind === 'point' ? 0.28 : 1);
            expect(cut.lead).toBeLessThan(15);
          }
          expect(r.rows.some(row => row.t >= scene.drawAt && row.prop)).toBe(false);
        }
      }
    });

    it(`${scene.id} on ${body} carries speed through the contact cues without crossing the camera`, () => {
      const hits = scene.cues.filter(c => 'sound' in c && (c.sound === 'exec_knife_stab' || c.sound === 'claymore_flesh_hit'));
      expect(hits).toHaveLength(scene.cuts!.length);
      const finish = scene.cues.find(c => 'call' in c && (c.call === 'release' || c.call === 'stock'));
      expect(finish?.t ?? hits.at(-1)!.t).toBe(scene.killAt);
      for (const type of ['trooper', 'brute'] as const) {
        const hands = realHands(), blade = new Line3(), axis = new Line3();
        const q = new Quaternion(), p = new Vector3(), near = new Vector3(), eye = new Vector3();
        const tips: Vector3[] = [], gaps: number[] = [];
        let nearest = Infinity;
        const hooks: ExecScene['hooks'] = {
          ...scene.hooks,
          frame(api, t, dt) {
            scene.hooks!.frame!(api, t, dt);
            if (t < scene.props[0]!.t || t >= scene.props[1]!.t) return;
            hands.propSocketWorld('furrow', 'guard', blade.start, q);
            hands.propSocketWorld('furrow', 'tip', blade.end, q);
            tips[Math.round(t * 200)] = blade.end.clone();
            // Include the stock behind the rear grip. A high crossing used to obscure the entire frame.
            axis.start.set(0, 0, 1.5).applyQuaternion(q).add(blade.end);
            axis.end.copy(blade.end);
            nearest = Math.min(nearest, axis.closestPointToPoint(eye, true, near).length());
            const hit = hits.find(c => Math.abs(t - c.t) < 1e-6);
            if (!hit || !('sound' in hit) || hit.at === 'player' || !hit.at) return;
            if (scene.ground) api.topOf(hit.at, p);
            else api.point(hit.at, p);
            api.toView(p, p);
            gaps.push(blade.closestPointToPoint(p, true, near).distanceTo(p));
          },
        };
        const report = armCheck({ ...scene, hooks }, body, { posed: true, type, dt: 0.005 });
        expect(report.notes).toEqual([]);
        expect(nearest).toBeGreaterThan(0.1);
        expect(gaps).toHaveLength(hits.length);
        expect(Math.max(...gaps)).toBeLessThan(0.05);
        for (const [i, { t }] of hits.entries()) {
          const frame = Math.round(t * 200);
          const minSpeed = scene.cuts![i]!.thrust ? 3.9 : 8;
          for (const offset of [-3, 3]) {
            expect(tips[frame]!.distanceTo(tips[frame + offset]!) / 0.015).toBeGreaterThan(minSpeed);
          }
        }
      }
    });
  }
});
