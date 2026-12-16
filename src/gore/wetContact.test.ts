import { Bone, MeshStandardMaterial, PerspectiveCamera, Quaternion, Vector3, type Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { HumanoidBone as H } from '../characters/rig';
import type { CharacterInstance, Ctx } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { Physics } from '../physics/Physics';
import { Decals } from '../render/Decals';
import type { MaterialPatcher } from '../render/materials/patch';
import type { BakedSet } from '../render/materials/TextureBaker';
import { makeCtx } from '../sandbox/harness';
import { BloodField } from './blood';
import type { SurfaceBloodField } from './surfaceBlood';
import { Tracks } from './tracks';

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const up = v(0, 1), wall = v(0, 0, 1);
const person = () => ({ bones: Array.from({ length: 17 }, () => new Bone()) } as unknown as CharacterInstance);
const surface = () => ({ paintContact: vi.fn() } as unknown as SurfaceBloodField);
function stage() {
  const time = { elapsed: 0 };
  const decals = new Decals({ apply: (m: MeshStandardMaterial) => m } as unknown as MaterialPatcher, {} as BakedSet);
  const ctx = makeCtx({
    time: time as Ctx['time'],
    player: { position: v() } as Ctx['player'],
    render: { decals } as unknown as Ctx['render'],
    physics: { raycastInto: (o: Vector3, _d: Vector3, _max: number, _group: number, hit: { point: Vector3; normal: Vector3 }) => {
      hit.point.set(o.x, 0, o.z);
      hit.normal.copy(up);
      return true;
    } } as unknown as Ctx['physics'],
  });
  const blood = new BloodField(ctx);
  return { time, decals, blood, wet: blood.contacts!, tracks: new Tracks(ctx, blood), paint: surface() };
}

describe('secondary contact film', () => {
  it('a print lifts once, only on its tread, and the second trail ends without becoming a new source', () => {
    const { tracks, blood, wet, decals } = stage();
    const a = {}, b = {}, c = {};
    const plant = (who: object, x: number, y = 0, z = 0) => {
      tracks.footfall(who, x, y, z, 1, 0);
      blood.update(0.016);
    };
    blood.addWetSpot(0, 0, 0, 0.24);
    plant(a, 0);
    plant(a, 0.65);
    expect(blood.wetAt(0.65, 0, 0)).toBe(false);
    expect(wet.boot(a, 0.65, 0, 0)).toBe(0);
    plant(b, 0.65, 0.1);
    plant(b, 0.65, 0, 0.09);
    expect(tracks.stepsOf(b)).toBe(0);
    plant(b, 0.7);
    expect(tracks.stepsOf(b)).toBe(4);
    plant(c, 0.65);
    const rng = vi.spyOn(Math, 'random');
    try {
      for (let i = 1; i < 8; i++) plant(b, 0.7, 0, i * 0.4);
      expect(rng).not.toHaveBeenCalled();
    } finally { rng.mockRestore(); }
    plant(c, 0.7, 0, 0.4);
    expect(tracks.stepsOf(c)).toBe(0);
    expect(decals.live('blood')).toBe(5);
    expect(wet.relays).toBe(1);
  });

  it('a raised sole cannot take a pool, and resting too long dries the carry as well as the print', () => {
    const { tracks, blood, time, wet } = stage();
    blood.addWetSpot(0, 0, 0, 0.24);
    const a = {};
    tracks.footfall(a, 0, 0.14, 0, 1, 0);
    expect(tracks.stepsOf(a)).toBe(0);
    tracks.footfall(a, 0, 0, 0, 1, 0);
    tracks.footfall(a, 1, 0, 0, 1, 0);
    blood.update(0.016);
    time.elapsed = 20;
    expect(wet.boot({}, 1, 0, 0)).toBe(0);
    tracks.footfall(a, 2, 0, 0, 1, 0);
    expect(tracks.stepsOf(a)).toBe(0);
  });

  it('a charged hand prints on a panel that moves and turns, and a different hand can carry it to the floor', async () => {
    const { blood, wet, time, paint, decals } = stage();
    const physics = await Physics.create();
    const panel = physics.addStaticBox(v(0, 1, -0.05), v(0.6, 1, 0.05), null, 'concrete');
    const first = person(), other = person();
    blood.addWetSpot(0, 0, 0, 0.42);
    wet.touch(first, H.handL, v(), up, null, paint);
    time.elapsed = 0.55;
    wet.touch(first, H.handR, v(0, 1), wall, panel, paint);
    expect(wet.deposits).toBe(0);
    wet.touch(first, H.handL, v(0, 1), wall, panel, paint);
    expect(decals.live('mark')).toBe(6);
    const base = decals.base('mark') * 16;
    const draw = () => decals.update(time.elapsed, null as unknown as Texture, new PerspectiveCamera());
    draw();
    const m = decals.mesh.instanceMatrix.array;
    expect(m[base + 12]).toBeCloseTo(0);
    panel.setTranslation(v(2, 1, 0));
    panel.setRotation(new Quaternion().setFromAxisAngle(up, Math.PI / 2));
    blood.update(0.016);
    draw();
    expect(m[base + 12]).toBeCloseTo(2.052);
    wet.touch(first, H.handL, v(2.05, 1), v(1), panel, paint);
    expect(wet.deposits).toBe(1);
    wet.touch(other, H.handR, v(0, 1), wall, panel, paint);
    wet.touch(other, H.handR, v(2.05, 1), v(-1), panel, paint);
    wet.touch(other, H.handR, v(2.12, 1), v(1), panel, paint);
    expect(wet.relays).toBe(0);
    wet.touch(other, H.handR, v(2.05, 1), v(1), panel, paint);
    expect(wet.relays).toBe(1);
    expect(paint.paintContact).toHaveBeenCalledTimes(2);
    time.elapsed = 1.1;
    wet.touch(other, H.handR, v(3), up, null, paint);
    expect(decals.live('blood')).toBeGreaterThan(1);
    expect(wet.boot({}, 3, 0, 0)).toBe(0);
    physics.world.removeCollider(panel, false);
    wet.update();
    draw();
    expect(m[base + 15]).toBe(0);
  });

  it('repeated pool reports do not generate fluid, a held glove does not pump, and growth adds only the new area', () => {
    const { wet, paint, time, blood } = stage();
    const a = person();
    for (let i = 0; i < 60; i++) {
      blood.addWetSpot(0, 0, 0, 0.2);
      wet.touch(a, H.handL, v(), up, null, paint);
      time.elapsed += 1 / 60;
    }
    wet.touch(person(), H.handL, v(), up, null, paint);
    expect(wet.pickups).toBe(1);
    expect(wet.deposits).toBe(0);
    blood.addWetSpot(0, 0, 0, 0.27);
    wet.touch(person(), H.handL, v(), up, null, paint);
    expect(wet.pickups).toBe(2);
    time.elapsed = 300;
    wet.touch(a, H.handL, v(1), up, null, paint);
    wet.touch(person(), H.handL, v(), up, null, paint);
    expect(wet.deposits).toBe(0);
    expect(wet.pickups).toBe(2);
  });

  it('rejects an opposite-side vest contact and forgets carried wetness across cuts, reuse and map clears', () => {
    const { wet, paint, time, blood } = stage();
    const a = person();
    blood.addWetSpot(0, 0, 0, 0.45);
    wet.touch(a, H.chest, v(), up, null, paint);
    time.elapsed += 0.4;
    wet.touch(a, H.chest, v(1), up.clone().negate(), null, paint);
    expect(wet.deposits).toBe(0);
    wet.glove(a, H.handL, 1);
    wet.glove(a, H.handR, 1);
    blood.forget(a, new Uint8Array(17).fill(1, H.handL, H.handL + 1));
    wet.touch(a, H.handL, v(2), up, null, paint);
    expect(wet.deposits).toBe(0);
    wet.touch(a, H.handR, v(2), up, null, paint);
    expect(wet.deposits).toBe(1);
    blood.forget(a);
    wet.touch(a, H.handR, v(3), up, null, paint);
    expect(wet.deposits).toBe(1);
    blood.sweep();
    expect(wet.boot({}, 2, 0, 0)).toBe(0);
  });

  it('can disable all new film handling', () => {
    const prev = Gore4.transfer;
    try {
      Gore4.transfer = false;
      expect(stage().blood.contacts).toBeNull();
    } finally { Gore4.transfer = prev; }
  });
});
