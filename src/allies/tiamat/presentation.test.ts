/**
 * TIAMAT's presentation path (presentation.ts): alone the tap only passes calls on (single player unchanged); on a co-op host
 * it records them, and a guest's player makes the same calls from the rows, after they have crossed the wire.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import { decodeTree, encodeTree } from '../../net/tree';
import { WORDS } from '../../net/world/pack';
import { OP, TiamatOpPlayer, TiamatTap } from './presentation';

function fakeCtx(at = new THREE.Vector3()) {
  const handle = { alive: true, setVolume: vi.fn(), setPitch: vi.fn(), setPosition: vi.fn(), stop: vi.fn() };
  const ctx = {
    time: { elapsed: 0, dt: 1 / 60 },
    player: { position: at, alive: true },
    camera: { addTrauma: vi.fn() },
    fx: { sparks: vi.fn(), ring: vi.fn(), smoke: vi.fn(), explosion: vi.fn(), tracer: vi.fn(), vaporRing: vi.fn(), attachEmitter: vi.fn(() => ({ stop() {}, alive: true })) },
    audio: { play: vi.fn(), playOneOf: vi.fn(), layer: vi.fn(), startLoop: vi.fn(() => handle) },
    render: { scene: new THREE.Scene(), lights: { flash: vi.fn() } },
  };
  return { ctx: ctx as unknown as Ctx, raw: ctx, handle };
}

/** As a row travels: packed as the world's events are, and read back. */
function wire(rows: unknown[][]): unknown[] {
  const bytes = new Uint8Array(8192);
  const end = encodeTree({ t: 'tfx', g: 1, l: rows }, bytes, 0, bytes.length, WORDS);
  expect(end).toBeGreaterThan(0);
  return (decodeTree(bytes.subarray(0, end), WORDS) as { l: unknown[] }).l;
}

describe('the tap', () => {
  it('alone, passes every call on unchanged and records nothing', () => {
    const { ctx, raw, handle } = fakeCtx();
    const tap = new TiamatTap(ctx);
    const p = new THREE.Vector3(1, 2, 3);
    tap.ctx.fx.sparks(p, p, 12, 0xffaa44);
    tap.ctx.audio.play('tiamat_melee', { position: p, volume: 0.9 });
    expect(tap.ctx.audio.startLoop('lance_beam_loop', { position: p })).toBe(handle);
    tap.ctx.render.lights.flash(p, 0xff0000, 10, 8, 0.1);
    tap.shake(p, 20, 0.4, true);
    expect(raw.fx.sparks).toHaveBeenCalledWith(p, p, 12, 0xffaa44);
    expect(raw.audio.play).toHaveBeenCalledWith('tiamat_melee', { position: p, volume: 0.9 });
    expect(raw.render.lights.flash).toHaveBeenCalledWith(p, 0xff0000, 10, 8, 0.1);
    expect(raw.camera.addTrauma).toHaveBeenCalledTimes(1);
    expect(tap.take()).toBeNull();
    // Everything else on ctx is the game's own.
    expect(tap.ctx.time).toBe(raw.time);
    expect(tap.ctx.render.scene).toBe(raw.render.scene);
  });

  it('on a host, records effects, sounds, flashes, loops, shakes and kicks; mutes and thins as asked', () => {
    const { ctx, raw, handle } = fakeCtx();
    const tap = new TiamatTap(ctx);
    tap.on = true;
    const p = new THREE.Vector3(1.234, 2, 3);
    tap.ctx.fx.ring(p, p, '#ff4e1c', 7.5);
    tap.ctx.fx.explosion(p, { kind: 'shell', radius: 8, scale: 1.5 });
    tap.ctx.audio.play('tiamat_bootup', { position: p, volume: 1, pitch: 0.85 });
    const loop = tap.ctx.audio.startLoop('lance_beam_loop', { position: p, pitch: 0.8 });
    expect(loop).not.toBe(handle);
    loop.setPitch(1.2);
    loop.stop(0.2);
    expect(handle.stop).toHaveBeenCalledWith(0.2);
    tap.mute();
    tap.ctx.fx.smoke(p);
    tap.unmute();
    tap.thin(3);
    for (let i = 0; i < 6; i++) tap.ctx.fx.smoke(p);
    tap.unthin();
    tap.kick('vulcan', 0.11);
    tap.ctx.fx.attachEmitter(new THREE.Object3D(), 'smokeTrail' as never);
    const rows = tap.take()!;
    const codes = rows.map(r => r[0]);
    expect(codes).toEqual([1, 5, OP.play, OP.loopStart, OP.loopPitch, OP.loopStop, 2, 2, OP.kick]);
    expect(rows[0]).toEqual([1, [1.23, 2, 3], [1.23, 2, 3], 0xff4e1c, 7.5]);
    expect(raw.fx.smoke).toHaveBeenCalledTimes(7);
    expect(tap.loops.size).toBe(0);
  });

  it('tells a late player of the loops still going', () => {
    const { ctx } = fakeCtx();
    const tap = new TiamatTap(ctx);
    tap.on = true;
    tap.ctx.audio.startLoop('railgun_charge_loop', { volume: 0.5 });
    const b = tap.ctx.audio.startLoop('lance_beam_loop', {});
    b.stop();
    expect(tap.liveLoopRows()).toEqual([[OP.loopStart, 1, 'railgun_charge_loop', [null, 0.5]]]);
  });
});

describe('the player (a guest)', () => {
  it('makes the same calls from the rows, after the wire', () => {
    const host = fakeCtx(), guest = fakeCtx(new THREE.Vector3(0, 0, 5));
    const tap = new TiamatTap(host.ctx);
    tap.on = true;
    const p = new THREE.Vector3(10, 0, 0);
    tap.ctx.fx.sparks(p, new THREE.Vector3(0, 1, 0), 20, 0xffbb44);
    tap.ctx.fx.explosion(p, { kind: 'howitzer', radius: 14, scale: 2.1 });
    tap.ctx.audio.play('rocket_explosion', { position: p, volume: 1.25, pitch: 0.68 });
    tap.ctx.render.lights.flash(p, 0xff7722, 36, 48, 0.35);
    const kicks: unknown[] = [];
    const rounds: unknown[] = [];
    const player = new TiamatOpPlayer(guest.ctx, {
      kick: (k, a) => kicks.push([k, a]),
      roundFire: (...a) => rounds.push(a),
      roundFlash: () => {},
    });
    const recorded = tap.recordRounds({ fire: vi.fn(), flash: vi.fn(), clear: vi.fn() });
    recorded.fire('g105', p, new THREE.Vector3(30, 0, 0), 1.5, 0, Infinity);
    tap.kick('howitzer', 1);
    player.play(wire(tap.take()!), 0);
    expect(player.counts).toMatchObject({ played: 6, refused: 0 });
    expect(guest.raw.fx.sparks).toHaveBeenCalledWith(new THREE.Vector3(10, 0, 0), new THREE.Vector3(0, 1, 0), 20, 0xffbb44);
    expect(guest.raw.fx.explosion).toHaveBeenCalledWith(new THREE.Vector3(10, 0, 0), { radius: 14, kind: 'howitzer', scale: 2.1 });
    expect(guest.raw.audio.play).toHaveBeenCalledWith('rocket_explosion', { position: new THREE.Vector3(10, 0, 0), volume: 1.25, pitch: 0.68 });
    expect(guest.raw.render.lights.flash).toHaveBeenCalledWith(new THREE.Vector3(10, 0, 0), 0xff7722, 36, 48, 0.35);
    expect(kicks).toEqual([['howitzer', 1]]);
    expect((rounds[0] as unknown[])[0]).toBe('g105');
    expect((rounds[0] as unknown[])[5]).toBe(Infinity);
  });

  it('feels a shake by its own distance, and refuses rows that are not rows', () => {
    const guest = fakeCtx(new THREE.Vector3(0, 0, 10));
    const player = new TiamatOpPlayer(guest.ctx, { kick() {}, roundFire() {}, roundFlash() {} });
    player.play([[OP.shake, [0, 0, 0], 20, 0.4, 1], [OP.shake, [0, 0, 0], 5, 0.4, 1], 'x', [999], [0], [OP.play, 7], [OP.flash, [0, 0, 0]], null], 0);
    expect(guest.raw.camera.addTrauma).toHaveBeenCalledTimes(1);
    expect((guest.raw.camera.addTrauma.mock.calls[0]![0] as number)).toBeCloseTo(0.2);
    expect(player.counts.played).toBe(2);
    expect(player.counts.refused).toBe(6);
    player.play('not rows', 0);
  });

  it('starts, moves and stops loops; stops one gone quiet, and all of them on recall', () => {
    const guest = fakeCtx();
    const player = new TiamatOpPlayer(guest.ctx, { kick() {}, roundFire() {}, roundFlash() {} });
    player.play([[OP.loopStart, 4, 'lance_beam_loop', [[1, 2, 3], 0.85]], [OP.loopStart, 5, 'railgun_charge_loop', []]], 0);
    expect(player.liveLoops).toBe(2);
    player.play([[OP.loopPlace, 4, [2, 2, 2]], [OP.loopStop, 5, 0.1], [OP.loopStop, 99, 0]], 1);
    expect(guest.handle.setPosition).toHaveBeenCalledWith(new THREE.Vector3(2, 2, 2));
    expect(player.liveLoops).toBe(1);
    player.stopLoops(30, false);
    expect(player.liveLoops).toBe(0);
    player.play([[OP.loopStart, 6, 'lance_beam_loop', []]], 40);
    player.stopLoops();
    expect(player.liveLoops).toBe(0);
  });
});
