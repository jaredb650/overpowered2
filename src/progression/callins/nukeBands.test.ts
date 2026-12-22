import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, DamageInfo } from '../../core/contracts';
import type { EnemyInstance } from '../../core/gameplay';
import { DevFlags } from '../../core/devflags';
import { noop } from '../../core/stubs';
import { BlastWind } from '../../gore/nukeWind';
import { Physics } from '../../physics/Physics';
import { nuclearBand, packHit, unpackHit } from '../../net/world/hitWire';
import { NUKE } from '../data';
import { bandScale, fateAt, Fallout, frontAt } from './nukeBands';
import { Nuke, type NukeAftermath } from './nuke';
import type { StrikeKit } from './shared';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

describe('nuclear light and pressure', () => {
  it('moves a sheltered man out of the heat, even inside the old gib radius', () => {
    const at = [0, 21.99, 22, 54.9, 55, 109.9, 110, 199.99, 200, 420];
    expect(at.map((d) => fateAt(d, 1, false)).join('')).toBe('AABBCCDDEE');
    expect(at.map((d) => fateAt(d, 1, true)).join('')).toBe('BBEEEEEEEE');
  });

  it('uses playable ground span and caps both ends', () => {
    expect(bandScale(80)).toBeCloseTo(80 / 344);
    expect(bandScale(236)).toBeCloseTo(236 / 344);
    expect(bandScale(500)).toBe(1);
    expect(bandScale(0)).toBe(0.2);
    expect([4, 9, 17, 31, 52].map((d) => fateAt(d, bandScale(80), false)).join('')).toBe('ABCDE');
  });

  it('accelerates continuously to the old pressure speed', () => {
    expect(frontAt(0.5)).toBe(19);
    expect(frontAt(1)).toBeGreaterThan(38);
    expect(frontAt(3) - frontAt(2)).toBeCloseTo(NUKE.frontSpeed);
  });

  it('keeps live strips when the wind pool fills, then reuses cooled slots', () => {
    const wind = new BlastWind();
    const at = V(1), dir = V(0, 0, 1);
    for (let i = 0; i < Fallout.flakes; i++) wind.emit(1, at, dir, 0.4, true, false);
    const start = wind.mesh.geometry.getAttribute('start');
    wind.emit(1.1, V(8), dir, 0.4, false, true);
    expect(start.count).toBe(Fallout.flakes);
    expect(start.getX(0)).toBe(1);
    wind.emit(3, V(9), dir, 0.4, false, true);
    expect(start.getX(0)).toBe(9);
    wind.update(3);
    expect(wind.mesh.visible).toBe(true);
    wind.update(5);
    expect(wind.mesh.visible).toBe(false);
  });

  it('keeps legacy damage tuples readable and only accepts a band on a real nuke', () => {
    const d: DamageInfo = { source: 'nuke', type: 'true', amount: 999999, force: 90, point: V(), dir: V(1) };
    const wire = packHit(d);
    for (const bad of [null, 1, '', 'AB', 'Z']) nuclearBand(d, bad);
    expect(d.nukeBand).toBeUndefined();
    nuclearBand(d, 'B');
    expect(d.nukeBand).toBe('B');
    expect(packHit(d)).toEqual(wire);
    expect(unpackHit(wire)?.nukeBand).toBeUndefined();
    const other = { ...d, source: 'lance', nukeBand: undefined };
    nuclearBand(other, 'C');
    expect(other.nukeBand).toBeUndefined();
  });

  it.each([true, false])('kills each enemy once across both waves, switch %s', async (enabled) => {
    const physics = await Physics.create();
    const old = DevFlags.nukeBodies;
    DevFlags.nukeBodies = enabled;
    try {
      physics.addStaticBox(V(6, 2, 0), V(0.1, 2, 0.4), null, 'concrete');
      physics.flushQueries();
      const actors = Array.from(
        { length: 48 },
        (_, uid) =>
          ({
            uid,
            alive: true,
            velocity: V(),
            center: uid === 0 ? V(11, 1, 0) : V(0, 1, -uid * 3),
          }) as EnemyInstance,
      );
      const calls = new Map<number, string[]>();
      const light = vi.fn(),
        flash = vi.fn(),
        emit = vi.fn(),
        signal = vi.fn();
      const ctx = {
        physics,
        camera: noop(),
        hud: noop(),
        fx: noop(),
        audio: noop(),
        time: noop(),
        render: {
          scene: new THREE.Scene(),
          camera: new THREE.PerspectiveCamera(),
          lights: noop(),
          post: { flash, chromatic: vi.fn(), radialBlur: vi.fn() },
        },
        gore: { nuclear: { light } },
        player: { position: V(500) },
        events: { emit },
        campaign: { signal },
        enemies: {
          query(_p: THREE.Vector3, r: number, out: EnemyInstance[]) {
            out.length = 0;
            for (const e of actors) if (e.alive && e.center.length() <= r) out.push(e);
            return out.length;
          },
          afflict: vi.fn(),
          applyDamage(e: EnemyInstance, d: DamageInfo) {
            const hits = calls.get(e.uid) ?? [];
            hits.push(d.nukeBand ?? '-');
            calls.set(e.uid, hits);
            // In co-op a guest still sees it alive until the host replies.
            if (!enabled) e.alive = false;
          },
        },
      } as unknown as Ctx;
      const kit = { ctx, probe: { heightAt: () => NaN }, ordnance: noop() } as unknown as StrikeKit;
      const strike = new Nuke(kit, { point: V(), heading: V(1) }, noop<NukeAftermath>());
      strike.update(NUKE.sirenTime + 0.5);
      expect(calls.size).toBe(enabled ? 7 : 0);
      expect(light.mock.calls.filter((a) => a[4])).toHaveLength(enabled ? Fallout.full : 0);
      expect(flash).toHaveBeenCalledWith('#ffffff', NUKE.whiteout, enabled ? Fallout.white : NUKE.whiteoutSeconds);
      for (let i = 0; i < 400; i++) if (strike.update(1 / 60)) break;
      expect(calls.size).toBe(48);
      for (const list of calls.values()) expect(list).toHaveLength(1);
      expect(calls.get(0)).toEqual([enabled ? 'B' : '-']);
      expect(emit).toHaveBeenCalledTimes(1);
      expect(signal).toHaveBeenCalledTimes(1);
      strike.dispose();
    } finally {
      DevFlags.nukeBodies = old;
      physics.world.free();
    }
  });
});
