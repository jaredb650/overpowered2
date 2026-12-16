import { Bone, PerspectiveCamera, Scene, Skeleton, SkinnedMesh, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { MaterialLibrary, WoundHit } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Family } from '../gore/damageFamily';
import { CONTACT_SITES, ContactVisibility } from './contactVisibility';
import type { FxCore } from './core';
import { BloodLayer } from './layers/blood';
import { makeUniforms } from './layers/shared';
import { bloodPuff } from './recipes/blood';

function fixture() {
  const uniforms = makeUniforms();
  const contacts = new ContactVisibility(uniforms);
  const eye = new Vector3();
  const camera = new PerspectiveCamera(90, 2, 0.02, 50);
  const bone = new Bone();
  bone.position.set(0, 0, -2);
  bone.updateMatrixWorld();
  const body = { bones: [bone], epoch: 3 };
  const hit: WoundHit = {
    kind: 0, family: Family.rapid, point: new Vector3(0.2, 0.1, -2), dir: new Vector3(0, 0, -1),
    radius: 0.018, depth: 0.036, ragged: 0, bone: 0,
  };
  const project = (time: number, height = 600) => {
    contacts.project(camera, height * 2, height, time);
    return Array.from(uniforms.uContactSites.value.slice(0, 4 * uniforms.uContactCount.value));
  };
  return { camera, contacts, body, bone, hit, eye, project };
}

describe('fresh contact projection', () => {
  it('copies a temporary hit and tracks the posed bone, camera and current viewport', () => {
    const { contacts, hit, body, eye, camera, bone, project } = fixture();
    contacts.strike(hit, body, eye, 1);
    hit.point.set(87, 12, 0);
    expect(project(1).slice(0, 2)).toEqual([630, 315]);
    bone.position.x += 0.2;
    bone.updateMatrixWorld();
    camera.position.y = 0.2;
    camera.updateMatrixWorld();
    expect(project(1.03).slice(0, 2)).toEqual([660, 285]);
    const paused = project(1.03, 300);
    expect(paused.slice(0, 2)).toEqual([330, 142.5]);
    expect(project(1.03, 300)).toEqual(paused);
    expect(project(1.15)[3]).toBeGreaterThan(0);
    expect(project(1.21)).toHaveLength(0);
    expect(contacts.active).toBe(false);
  });

  it('uses the actual bind-space skin point and releases recycled actors', () => {
    const { contacts, hit, body, eye, bone, project } = fixture();
    const mesh = new SkinnedMesh();
    mesh.bind(new Skeleton([bone]));
    bone.position.x = 0.3;
    bone.updateMatrixWorld();
    const posed = { ...body, mesh };
    hit.surface = { point: new Vector3(0.1, 0, -2), normal: new Vector3(0, 0, 1), part: -1, mask: 1 };
    contacts.strike(hit, posed, eye, 2);
    hit.surface.point.set(0, 0, 0);
    expect(project(2).slice(0, 2)).toEqual([660, 300]);
    posed.epoch++;
    expect(project(2.04)).toHaveLength(0);
  });

  it('merges a volley only on the same surface, caps the set and forgets all hits on clear', () => {
    const { contacts, hit, body, eye, project } = fixture();
    hit.family = Family.spread;
    contacts.strike(hit, body, eye, 0);
    const initial = project(0);
    hit.point.x += 0.04;
    contacts.strike(hit, body, eye, 0);
    const merged = project(0);
    expect(merged).toHaveLength(4);
    expect(merged[0]).toBeCloseTo(633);
    expect(merged[2]).toBeLessThan(initial[2]!);
    contacts.strike(hit, { ...body }, eye, 0);
    expect(project(0)).toHaveLength(8);
    for (let i = 1; i <= 4; i++) contacts.strike(hit, body, eye, i * 0.01);
    expect(project(0.04)).toHaveLength(CONTACT_SITES * 4);
    contacts.clear();
    expect(project(0.04)).toHaveLength(0);
    expect(contacts.fanAt(hit.point, 0.04)).toBe(0);
  });

  it('ignores other families, missing bones, distant strikes, unrelated releases and offscreen sites', () => {
    const { contacts, hit, body, eye, project } = fixture();
    contacts.strike({ ...hit, family: Family.edge }, body, eye, 0);
    contacts.strike({ ...hit, bone: 2 }, body, eye, 0);
    contacts.strike({ ...hit, point: new Vector3(0, 0, -9) }, body, eye, 0);
    expect(contacts.active).toBe(false);
    contacts.strike({ ...hit, point: new Vector3(5, 0, -1) }, body, eye, 0);
    expect(project(0)).toHaveLength(0);
    contacts.strike({ ...hit, family: Family.heavy }, body, eye, 1);
    expect(Math.abs(contacts.fanAt(hit.point, 1))).toBe(1);
    expect(contacts.fanAt(hit.point, 1.03)).toBe(0);
    expect(contacts.fanAt(new Vector3(1, 0, -2), 1)).toBe(0);
  });

  it('only opens the confirmation gap for a central strike on its own tick', () => {
    const { contacts, hit, body, eye, camera } = fixture();
    expect(contacts.atCenter(camera, 0)).toBe(false);
    contacts.strike(hit, body, eye, 1);
    expect(contacts.atCenter(camera, 1)).toBe(false);
    hit.point.x = 0;
    contacts.strike(hit, body, eye, 2);
    expect(contacts.atCenter(camera, 2)).toBe(true);
    expect(contacts.atCenter(camera, 2.01)).toBe(false);
    hit.point.z = -6;
    contacts.strike(hit, body, eye, 3);
    expect(contacts.atCenter(camera, 3)).toBe(false);
    hit.point.z = 1;
    contacts.strike(hit, body, eye, 4);
    expect(contacts.atCenter(camera, 4)).toBe(false);
  });

  it.each(['bullet', 'shotgun', 'blowout'] as const)('fans only airborne %s lobes and preserves sizes, timing, strands and RNG', kind => {
    const { contacts, hit, body, eye } = fixture();
    const rng = vi.spyOn(Math, 'random').mockReturnValue(0.61);
    const flag = DevFlags.liquidSheets;
    try {
      const emit = (sheets: boolean, active: boolean, time: number) => {
        DevFlags.liquidSheets = sheets;
        const blood = new BloodLayer(new Scene(), makeUniforms(), { patch() {} } as unknown as MaterialLibrary, 64);
        const core = { blood, bloodNow: time, contacts } as unknown as FxCore;
        if (active) contacts.strike(hit, body, eye, time);
        rng.mockClear();
        bloodPuff(core, hit.point, hit.dir, 0.8, 1.15, kind);
        const data = blood.ring.data.slice(0, blood.ring.highCount * blood.ring.stride);
        for (let i = 3; i < data.length; i += 16) data[i] = Math.round((data[i]! - time) * 10000);
        return { data, draws: rng.mock.calls.length };
      };
      const base = emit(true, false, 11), current = emit(true, true, 12);
      expect(current.draws).toBe(base.draws);
      expect(current.data.length).toBe(base.data.length);
      expect(current.data).not.toEqual(base.data);
      for (let i = 0; i < current.data.length; i += 16) {
        if (base.data[i + 10]! >= 0) continue;
        // Only velocities and the fractional splash shape code may change.
        for (const key of [4, 5, 6, 10]) current.data[i + key] = base.data[i + key]!;
      }
      expect(current.data).toEqual(base.data);
      expect(emit(false, true, 13)).toEqual(emit(false, false, 14));
    } finally {
      DevFlags.liquidSheets = flag;
      rng.mockRestore();
    }
  });
});
