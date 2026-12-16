import { Bone, PerspectiveCamera, Scene, Texture, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { WoundHit } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { Family } from '../gore/damageFamily';
import { ContactVisibility } from './contactVisibility';
import type { FxCore } from './core';
import { FlashLayer } from './layers/flashes';
import { makeUniforms } from './layers/shared';
import { SmokeLayer, SmokeMode } from './layers/smoke';
import { StreakLayer } from './layers/streaks';
import { muzzleFlash } from './recipes/muzzle';

describe('glare at close contacts', () => {
  it('keeps independent depths for a same-tick pair when the viewport shrinks and one actor recoils', () => {
    const u = makeUniforms();
    const contacts = new ContactVisibility(u);
    const camera = new PerspectiveCamera(90, 1.6, 0.01, 50);
    const actors = [-1, 1].map(sign => {
      const bone = new Bone();
      bone.position.set(0.12 * sign, 0, -2);
      bone.updateMatrixWorld();
      const body = { bones: [bone], epoch: 1 };
      const hit: WoundHit = {
        kind: 2, family: Family.spread, radius: 0.034, depth: 0.06, ragged: 0, bone: 0,
        point: bone.position.clone(), dir: new Vector3(0, 0, -1),
      };
      contacts.strike(hit, body, camera.position, 1);
      return bone;
    });
    contacts.project(camera, 1440, 900, 1);
    const sites = u.uContactSites.value;
    const depths = u.uContactDepth.value;
    expect(u.uContactCount.value).toBe(2);
    expect(u.uContactBurst.value).toBe(true);
    expect([sites[0], sites[4]]).toEqual([693, 747]);
    expect([depths[0], depths[1]]).toEqual([2, 2]);
    const scale = depths[3]!;
    actors[1]!.position.z = -3;
    actors[1]!.updateMatrixWorld();
    contacts.project(camera, 720, 450, 1.05);
    expect([sites[0], sites[4]]).toEqual([346.5, 369]);
    expect([depths[0], depths[1]]).toEqual([2, 3]);
    expect(depths[3]).toBe(scale * 4);
    expect(sites[0]! * Math.sqrt(depths[3]!)).toBeCloseTo(693 * Math.sqrt(scale));
    contacts.project(camera, 720, 450, 1.2);
    expect(u.uContactCount.value).toBe(0);
    expect(u.uContactBurst.value).toBe(false);
  });

  it('requires same-tick neighbours, preserves merged marks and clears the response with their body', () => {
    const u = makeUniforms(), contacts = new ContactVisibility(u);
    const camera = new PerspectiveCamera(90, 1.6, 0.01, 50);
    const bone = new Bone(), body = { bones: [bone], epoch: 1 };
    function hit(x: number, time: number) {
      contacts.strike({
        kind: 2, family: Family.spread, radius: 0.034, depth: 0.06, ragged: 0, bone: 0,
        point: new Vector3(x, 0, -2), dir: new Vector3(0, 0, -1),
      }, body, camera.position, time);
      contacts.project(camera, 1440, 900, time);
      return u.uContactBurst.value;
    }
    expect(hit(0, 1)).toBe(false);
    expect(hit(0.02, 1.01)).toBe(false);
    expect(hit(0.8, 1.01)).toBe(false);
    contacts.clear();
    expect(hit(0.8, 1.01)).toBe(false);
    expect(hit(0.81, 1.01)).toBe(true);
    expect(u.uContactCount.value).toBe(1);
    body.epoch++;
    contacts.project(camera, 1440, 900, 1.05);
    expect(u.uContactBurst.value).toBe(false);
    const flag = Gore6.clarity;
    try {
      Gore6.clarity = false;
      expect(hit(0, 1.1)).toBe(false);
      expect(hit(0.02, 1.1)).toBe(false);
      expect(u.uContactCount.value).toBe(1);
    } finally {
      Gore6.clarity = flag;
    }
  });

  it.each(['view', 'near', 'world', 'no contacts'])('keeps %s spark paths, sizes, clocks and random draws', mode => {
    const scene = new Scene(), u = makeUniforms();
    const flash = new FlashLayer(scene, u, 8);
    const view = new FlashLayer(scene, u, 8, 'fx.muzzleView');
    const smoke = new SmokeLayer(scene, u, new Texture(), 4);
    const sparks = new StreakLayer(scene, u, 16);
    const camera = new PerspectiveCamera();
    const core = {
      ctx: { render: { lights: { flash() {} }, camera, viewCamera: camera } },
      birth: 0.4, playerNow: 0.5, contacts: mode === 'no contacts' ? undefined : new ContactVisibility(u),
      muzzle: flash, muzzleView: view, smoke, streaks: sparks,
    } as unknown as FxCore;
    const local = mode !== 'world';
    const flag = Gore6.clarity;
    const rng = vi.spyOn(Math, 'random').mockReturnValue(0.61);
    function fire(enabled: boolean) {
      Gore6.clarity = enabled;
      for (const { ring } of [smoke, sparks, flash, view]) ring.clear();
      rng.mockClear();
      muzzleFlash(core, new Vector3(0, 0, local ? -1 : -4), new Vector3(0, 0, -1), 'shotgun', mode === 'view');
      const star = local ? view : flash;
      expect(star.ring.countLive(0.51)).toBe(4);
      expect(sparks.ring.countLive(0.5)).toBe(4);
      expect(sparks.ring.countLive(0.7)).toBe(0);
      expect(smoke.ring.data[19]).toBe(local && core.contacts ? SmokeMode.ViewWisp : SmokeMode.Soot);
      return { draws: rng.mock.calls.length, star: star.ring.data.slice(), smoke: smoke.ring.data.slice(),
        streaks: sparks.ring.data.slice(0, sparks.ring.stride * sparks.ring.highCount) };
    }
    try {
      const prior = fire(false), current = fire(true);
      for (let i = 19; i < current.streaks.length; i += sparks.ring.stride) {
        expect(prior.streaks[i]).toBe(0);
        expect(current.streaks[i]).toBe(local && core.contacts ? -1 : 0);
        current.streaks[i] = 0;
      }
      expect(current).toEqual(prior);
    } finally {
      rng.mockRestore();
      Gore6.clarity = flag;
    }
  });
});
