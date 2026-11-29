import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ctx, RayHit } from '../../core/contracts';
import { noop } from '../../core/stubs';
import { FireSim } from '../../world/fire';
import { FIRE_WIRE, FireNet, packFireCell, validFireCellWire } from './fire';
import { WorldContext } from './context';
import { eventClasses } from '../worldProtocol';
import type { CoopSession } from '../index';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = new THREE.Vector3(0, 1, 0);

function makeFireCtx(): { ctx: Ctx; fire: FireSim } {
  const ctx = {
    physics: {
      raycastInto(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, _mask: number, out: RayHit): boolean {
        if (dir.y < -0.5 && origin.y >= 0 && origin.y <= maxDist) {
          out.point.set(origin.x, 0, origin.z);
          out.normal.set(0, 1, 0);
          out.distance = origin.y;
          out.surface = 'dirt';
          out.collider = null;
          return true;
        }
        return false;
      },
    },
    fx: noop('fx'),
    audio: { ...noop('audio'), has: () => false, play: () => {}, startLoop: () => null },
    render: { decals: { add: () => {}, stampScorchFloor: () => {} }, lights: { flash: () => {} } },
    player: { alive: true, position: V(0, 0, 0), takeDamage: vi.fn() },
    enemies: { query: () => 0, applyDamage: vi.fn(), afflict: vi.fn() },
    events: { on: () => () => {}, emit: () => {} },
    time: { dt: 1 / 60, realDt: 1 / 60, elapsed: 0 },
  } as unknown as Ctx;
  const fire = new FireSim(ctx, { dirX: 1, dirZ: 0, speed: 2, gust: 0, dryness: 1.2, wetness: 0 });
  (ctx as unknown as { world: unknown }).world = { objects: { fire } };
  return { ctx, fire };
}

function makeFakeSession(hosting: boolean, sent: { event: unknown; to?: string }[]): {
  session: CoopSession;
  deliver(event: unknown, from: string): void;
} {
  const handlers: ((event: unknown, from: string, bytes: number) => void)[] = [];
  const session = {
    hosting,
    id: hosting ? 'host' : 'guest-1',
    remotes: new Map(),
    lobby: {
      you: hosting ? 'host' : 'guest-1',
      players: [{ id: 'host', host: true, slot: 0 }, { id: 'guest-1', host: false, slot: 1 }],
      gameplay: () => () => 0,
      events: (_name: string, fn: (event: unknown, from: string, bytes: number) => void) => {
        handlers.push(fn);
        return {
          bytes: 32,
          send: (event: unknown, to?: string) => {
            sent.push({ event, to });
            return 1;
          },
          flush: () => {},
        };
      },
    },
  } as unknown as CoopSession;
  return {
    session,
    deliver(event: unknown, from: string) {
      for (const fn of handlers) fn(event, from, 32);
    },
  };
}

describe('co-op world fire replication (net/world/fire.ts)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['performance'] }); });
  afterEach(() => { vi.useRealTimers(); });

  it('registers fire_cells and fire_ext wire classes and validates packed tuples', () => {
    expect(eventClasses().get('fire_cells')).toBe(FIRE_WIRE.fire_cells);
    expect(eventClasses().get('fire_ext')).toBe(FIRE_WIRE.fire_ext);

    const packed = packFireCell(3, 0, -4, 'raging', 'napalm', 0.85, 4.212, 0.01, -5.604);
    expect(validFireCellWire(packed)).toBe(true);
    expect(validFireCellWire([0, 0, 0, 99, 0, 50, 0, 0, 0])).toBe(false);
    expect(validFireCellWire([NaN, 0, 0, 1, 1, 50, 0, 0, 0])).toBe(false);
    expect(validFireCellWire([0, 0, 0])).toBe(false);
  });

  it('replicates host fire cells, extinguish pulses, and late-join snapshots to guests', () => {
    const hostSent: { event: unknown; to?: string }[] = [];
    const guestSent: { event: unknown; to?: string }[] = [];
    const hostSide = makeFireCtx();
    const guestSide = makeFireCtx();
    const hostLink = makeFakeSession(true, hostSent);
    const guestLink = makeFakeSession(false, guestSent);

    const hw = new WorldContext(hostSide.ctx, hostLink.session);
    const gw = new WorldContext(guestSide.ctx, guestLink.session);
    const hostNet = new FireNet(hw);
    const guestNet = new FireNet(gw);
    hw.ready = true;
    gw.ready = true;
    hostNet.begin();
    guestNet.begin();

    expect(hostSide.fire.remoteControlled).toBe(false);
    expect(guestSide.fire.remoteControlled).toBe(true);

    // Host spills fuel and steps simulation so cells ignite & emit sync deltas.
    hostSide.fire.spillFuel(V(2, 0, 2), UP, 1.8, 'napalm', 1.4);
    for (let i = 0; i < 10; i++) hostSide.fire.update(0.05);
    expect(hostSide.fire.activeCount).toBeGreaterThan(0);

    // Flush host batches and deliver to guest.
    hostNet.update(performance.now() + 200);
    expect(hostSent.length).toBeGreaterThan(0);
    for (const msg of hostSent.splice(0)) {
      guestLink.deliver(msg.event, 'host');
    }
    expect(guestSide.fire.activeCount).toBeGreaterThan(0);
    expect(guestNet.stats.receivedCells).toBeGreaterThan(0);

    // Late-joining guest catchUp sends snapshot chunks directly to the peer.
    hostNet.catchUp('guest-2');
    expect(hostNet.stats.snapshots).toBe(1);
    expect(hostSent.some(m => m.to === 'guest-2')).toBe(true);
    hostSent.length = 0;

    // Host extinguishes the fire -> guest receives fire_ext and snuffs its local mirror.
    hostSide.fire.extinguishRadius(V(2, 0, 2), 6.0);
    for (const msg of hostSent.splice(0)) {
      guestLink.deliver(msg.event, 'host');
    }
    expect(guestNet.stats.extinguished).toBe(1);
    expect(guestSide.fire.activeCount).toBe(0);

    hostNet.dispose();
    guestNet.dispose();
    expect(guestSide.fire.remoteControlled).toBe(false);
  });
});
