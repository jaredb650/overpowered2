import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../../core/contracts';
import type { ExplosionSpec } from '../../core/gameplay';
import { hullFlags, hullHealth } from '../../vehicles/drive/types';
import { carry, carrierLinks, Hold } from '../../weapons/hold';
import { makeRange } from '../../weapons/testkit';
import type { WorldEvent } from '../worldProtocol';
import type { WorldContext } from './context';
import { DriveBodies, smoothParkedPose, validHullPose } from './driveBodies';
import { RemoteFire, type LoopEvent } from './remoteFire';
import { Router } from './router';
import { SIDE } from './sideList';

const pose = (x: number, y = 0, yaw = 0): number[] => [x, y, 0, yaw, 0, 0, 0, 0, 0, 0, 0, 0, 64];

function world(hosting: boolean) {
  const scene = new THREE.Scene();
  const time = { realElapsed: 0 };
  let uid = 0;
  const vehicles: ReturnType<typeof makeHull>[] = [];
  const radialListeners = new Set<(center: THREE.Vector3, radius: number, strength: number) => void>();
  let side: (packet: unknown) => void = () => {};
  const sendSide = vi.fn<(kind: number, value: unknown, to?: string) => void>();
  const send = vi.fn<(event: WorldEvent) => void>();
  const raycast = vi.fn(() => ({}));
  const ctx = { time, physics: { radialListeners, raycast }, progression: { driveables: { vehicles, spawn } } };
  const w = {
    ctx, hosting, ready: true, send, side: (_: number, read: typeof side) => { side = read; },
    sendSide: (kind: number, packet: unknown, to?: string) => sendSide(kind, structuredClone(packet), to),
    session: { lobby: { me: { slot: hosting ? 0 : 1 } } },
  } as unknown as WorldContext;
  function makeHull(kind: string, position = new THREE.Vector3(), yaw = 0, opts?: { poolSlot: string | null; captured?: string }) {
    const root = new THREE.Object3D();
    const body = new THREE.Object3D();
    root.add(body);
    scene.add(root);
    root.position.copy(position);
    root.rotation.y = yaw;
    return {
      uid: ++uid, captured: opts?.captured, flags: 64, alive: true, occupied: false, isRemoteDriven: false, remoteHidden: false, coopParkedReplica: false,
      def: { id: kind, mass: 2 }, poolSlot: opts?.poolSlot ?? null, stickyCarrier: carry(null, body, root),
      position: root.position, yaw, velocity: new THREE.Vector3(), phys: { speed: 0 },
      setRemoteHidden(on: boolean) { this.remoteHidden = on; },
      wirePose(out: number[]) {
        out.splice(0, out.length, ...pose(this.position.x, this.position.y, this.yaw));
        out[12] = this.flags;
        return out;
      },
      applyParkedPose(p: number[]) { this.flags = p[12]!; this.position.set(p[0]!, p[1]!, p[2]!); this.yaw = root.rotation.y = p[3]!; },
      dispose() { this.alive = false; root.removeFromParent(); },
    };
  }
  function spawn(...args: Parameters<typeof makeHull>) {
    const vehicle = makeHull(...args);
    vehicles.push(vehicle);
    return vehicle;
  }
  const bodies = new DriveBodies(w);
  return { w, scene, bodies, time, vehicles, spawn, send, sendSide, radialListeners, hear: (packet: unknown) => side(packet) };
}

describe('riderless vehicle snapshots', () => {
  it('introduces a guest-staged parked hull once and adopts the existing guest model', () => {
    const host = world(true), guest = world(false);
    const local = guest.spawn('moto', new THREE.Vector3(4, 0, 0));
    guest.bodies.update(0.016);
    const event = guest.send.mock.lastCall![0] as Extract<WorldEvent, { t: 'drvstage' }>;
    expect(event).toMatchObject({ t: 'drvstage', id: 'moto' });
    host.bodies.stage(event.v, 2, 'moto', null, event.p, new THREE.Vector3());
    host.bodies.stage(event.v, 1, 'moto', null, event.p, new THREE.Vector3(200, 0, 0));
    expect(host.vehicles).toHaveLength(0);
    host.bodies.stage(event.v, 1, 'moto', null, event.p, new THREE.Vector3());
    host.bodies.stage(event.v, 1, 'moto', null, event.p, new THREE.Vector3());
    expect(host.vehicles).toHaveLength(1);
    host.bodies.update(0.016);
    guest.hear(host.sendSide.mock.lastCall![1]);
    expect(guest.vehicles).toEqual([local]);
    expect(local.coopParkedReplica).toBe(true);
    guest.time.realElapsed += 2;
    guest.bodies.update(0.016);
    expect(guest.send).toHaveBeenCalledOnce();
  });

  it('reuses the hull identity across dismount, relays the host motion, and ignores reordered state', () => {
    const host = world(true), guest = world(false);
    const key = 0x2000001;
    const puppet = new THREE.Object3D();
    host.scene.add(puppet);
    host.bodies.ride(key, 1, 'moto', carry(null, puppet));
    expect(host.bodies.canDrive(key, 2, 'moto', pose(0), new THREE.Vector3())).toBe(false);
    const hold = new Hold();
    const link = carrierLinks(host.w.ctx).get(key)!;
    hold.toCarrierLocal(link, new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0));
    const drive = (x: number) => host.bodies.park(key, 'moto', null, pose(x, 4), [20, -3, 0], false);
    drive(4);
    const bike = host.vehicles[0]!;
    expect(bike.velocity.toArray()).toEqual([20, -3, 0]);
    expect(bike.coopParkedReplica).toBe(false);
    host.bodies.update(0.01);
    expect(host.sendSide.mock.lastCall?.[0]).toBe(SIDE.driveables);
    const first = host.sendSide.mock.lastCall![1];
    guest.hear(first);
    const copy = guest.vehicles[0]!;
    expect(copy.coopParkedReplica).toBe(true);
    expect(copy.position.toArray()).toEqual([4, 4, 0]);
    bike.position.set(10, 1, 0);
    host.time.realElapsed += 0.1;
    host.bodies.update(0.1);
    guest.hear(host.sendSide.mock.lastCall![1]);
    guest.hear(first);
    guest.bodies.update(0.03);
    expect(copy.position.x).toBeGreaterThan(4);
    expect(copy.position.x).toBeLessThan(10);
    for (let i = 0; i < 10; i++) guest.bodies.update(0.1);
    expect(copy.position.toArray()).toEqual([10, 1, 0]);
    const at = new THREE.Vector3(), normal = new THREE.Vector3();
    expect(hold.follow(at, normal, 0)).toBe(true);
    expect(at.toArray()).toEqual([10, 2, 0]);
    for (const push of host.radialListeners) push(new THREE.Vector3(9, 1, 0), 4, 100);
    expect(bike.velocity.x).toBeGreaterThan(20);
    expect(guest.radialListeners.size).toBe(0);
    host.bodies.dispose();
    expect(host.radialListeners.size).toBe(0);
  });

  it('keeps a damaged captured transport distinct from the standard truck after a guest dismount', () => {
    const host = world(true), guest = world(false);
    const p = pose(7);
    p[12] = hullFlags('truck', 0.323) | 64;
    expect(validHullPose(p)).toBe(true);
    host.bodies.park(0x2000001, 'bastion', null, p, [0, 0, 0], false);
    host.bodies.update(0.016);
    guest.hear(host.sendSide.mock.lastCall![1]);
    expect(host.vehicles[0]!.captured).toBe('truck');
    expect(guest.vehicles[0]!.captured).toBe('truck');
    expect(hullHealth(guest.vehicles[0]!.flags)).toBeCloseTo(0.323);
    p[12] = 7 << 8;
    expect(validHullPose(p)).toBe(false);
    p[12] = 1001 << 11;
    expect(validHullPose(p)).toBe(false);
  });

  it('validates incomplete rows and interpolates angle wraparound toward rest', () => {
    expect(validHullPose(pose(Infinity))).toBe(false);
    expect(validHullPose(pose(0).slice(0, 12))).toBe(false);
    const current = pose(0, 0, Math.PI - 0.05);
    const target = pose(0, 0, -Math.PI + 0.05);
    smoothParkedPose(current, target, 0.01);
    expect(current[3]).toBeGreaterThan(Math.PI - 0.05);
    smoothParkedPose(current, target, 1);
    expect(current).toEqual(target);
  });
});

describe('host detonation of a guest vehicle charge', () => {
  it('validates the hull and shot, then spends the exact attachment once at the host pose', async () => {
    const r = await makeRange();
    const router = new Router();
    const sent: { event: WorldEvent; to?: string }[] = [], relayed: WorldEvent[] = [];
    const projectiles = r.combat.projectiles;
    const explode = vi.spyOn(r.combat, 'explode').mockImplementation(() => {});
    const creditAs = vi.fn(() => null);
    r.ctx.coop = { hosting: true, world: { creditAs } } as unknown as Ctx['coop'];
    const slot = 1, tag = 2, key = 0x1000001;
    const carrier = carry(null, new THREE.Object3D());
    new THREE.Scene().add(carrier.root);
    const link = { id: key, current: carrier, reach: 2 };
    carrierLinks(r.ctx).set(key, link);
    const remote = { player: { slot }, watcher: {
      stuck: (id: number, at: THREE.Vector3, n: THREE.Vector3, vehicle: number, bone: number) =>
        projectiles.hold((slot << 16) | id, at, n, vehicle, bone),
    } };
    const w = {
      ctx: r.ctx, hosting: true, ready: true, router, listen() {}, life: () => ({ down: false }),
      session: { lobby: { me: { slot: 0 }, pingOf: () => 0 }, remotes: new Map([['guest', remote]]) },
      send: (event: WorldEvent, to?: string) => sent.push({ event, to }), relay: (event: WorldEvent) => relayed.push(event),
      sender: () => remote,
    } as unknown as WorldContext;
    new RemoteFire(w);
    const hear = (event: LoopEvent) => router.dispatch(event, 'guest', true, 1000);
    const stick: LoopEvent = { t: 'loop', k: 'stick', i: tag, v: key, at: [1, 0, 0], n: [0, 1, 0] };
    hear(stick);
    expect(relayed).toHaveLength(0);

    projectiles.spawn({
      kind: 'shell', team: 'player', source: 'satchel', origin: new THREE.Vector3(1, 0, 0), velocity: new THREE.Vector3(),
      damage: 1, sticky: true, cosmetic: true, tag: (slot << 16) | tag,
    });
    hear({ ...stick, at: [10, 0, 0] });
    hear({ ...stick, v: key + 1 });
    hear({ ...stick, n: [0, 2, 0] });
    expect(relayed).toHaveLength(0);
    hear(stick);
    expect(relayed).toHaveLength(1);
    carrier.root.position.set(30, 4, 5);
    carrier.root.rotation.y = Math.PI / 2;
    const pop: LoopEvent = { t: 'loop', k: 'pop', i: tag };
    hear({ ...pop, i: tag + 1 });
    expect(explode).not.toHaveBeenCalled();
    hear(pop);
    hear(pop);
    expect(explode).toHaveBeenCalledOnce();
    const [center, blast] = explode.mock.calls[0]! as [THREE.Vector3, ExplosionSpec];
    expect(center.toArray()).toEqual([30, 4.15, 4]);
    expect(blast).toMatchObject({ radius: 10.5, damage: 420, source: 'satchel', remoteSelf: 'guest' });
    expect(creditAs.mock.calls).toEqual([['guest'], [null]]);
    expect(sent.filter(d => d.to === undefined)).toEqual([{ event: { t: 'loop', k: 'pop', i: tag, slot } }]);
    expect(projectiles.active).toHaveLength(0);
  });
});
