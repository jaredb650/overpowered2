/**
 * A guest's Dread, Decoy and Bulwark run on the host (net/world/implants.ts): the host checks the request against the guest's
 * body, runs the real chip effect on its own enemies and fire as that guest's, and tells every screen what stands.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BulwarkChip, DecoyChip } from '../../contracts/chipsTactical';
import { DreadChip } from '../../contracts/chipsCombat';
import { EventBus } from '../../core/events';
import type { Ctx, GameEvents } from '../../core/contracts';
import { everyPlayer } from '../../enemies/attacks';
import { SharedImplants, type ImplantEvent } from './implants';
import type { WorldContext } from './context';

const PLAYERS = [
  { id: 'host', slot: 0, name: 'HostAlpha' },
  { id: 'g1', slot: 1, name: 'GuestBravo' },
];

interface Side {
  ctx: Ctx;
  mod: SharedImplants;
  sent: ImplantEvent[];
  relayed: ImplantEvent[];
  feeds: string[];
  deliver(ev: ImplantEvent, from: string, now?: number): void;
  scene: THREE.Scene;
  decoy: DecoyChip;
  bulwark: BulwarkChip;
  husks: { alive: boolean; machine: boolean; position: THREE.Vector3; stagger?: number }[];
  /** Host: where the guest's body is, as the host last saw it. */
  guestAt: THREE.Vector3;
  down: { value: boolean };
}

function side(hosting: boolean, id: string, guestAt = new THREE.Vector3(0, 0, 0)): Side {
  const events = new EventBus<GameEvents>();
  const sent: ImplantEvent[] = [], relayed: ImplantEvent[] = [], feeds: string[] = [];
  const scene = new THREE.Scene();
  const husks = [
    { alive: true, machine: false, position: new THREE.Vector3(8, 0, 0) },
    { alive: true, machine: false, position: new THREE.Vector3(40, 0, 0) },
  ];
  const ctx = {
    events,
    time: { elapsed: 10, dt: 0.016 },
    player: { position: new THREE.Vector3(100, 0, 100), eye: new THREE.Vector3(100, 1.6, 100), alive: true, forward: new THREE.Vector3(0, 0, -1), velocity: new THREE.Vector3() },
    enemies: { alive: husks },
    fx: { ring: vi.fn(), sparks: vi.fn() },
    hud: { feed: vi.fn((m: string) => { feeds.push(m); }) },
    render: { scene, sweep: vi.fn() },
    audio: { play: vi.fn() },
    combat: { explode: vi.fn() },
  } as unknown as Ctx;
  const chips = { registerHandler: () => {}, chargeChip: () => {}, rack: { fitted: [] } } as never;
  const decoy = new DecoyChip(ctx, chips);
  const bulwark = new BulwarkChip(ctx, chips);
  const dread = new DreadChip(ctx, chips);
  (ctx as { contracts: unknown }).contracts = { decoy, bulwark, dread };
  const down = { value: false };
  let handler: ((v: ImplantEvent, from: string, now: number) => void) | null = null;
  const body = guestAt.clone();
  const w = {
    ctx, hosting,
    session: { hosting, lobby: { you: id, me: PLAYERS.find(p => p.id === id) } },
    listen: (ev: string, fn: (arg: never) => void) => events.on(ev as never, fn),
    send: (ev: ImplantEvent) => { sent.push(ev); },
    relay: (ev: ImplantEvent) => { relayed.push(ev); },
    playerOf: (from: string, s?: number) => PLAYERS.find(p => (hosting ? p.id === from : p.slot === s)),
    sender: (from: string) => (from === 'g1' ? { char: { root: { position: body } } } : null),
    life: () => ({ get down() { return down.value; } }),
    router: { both: (_t: string, fn: typeof handler) => { handler = fn; } },
  } as unknown as WorldContext;
  const mod = new SharedImplants(w);
  return { ctx, mod, sent, relayed, feeds, scene, decoy, bulwark, husks, guestAt: body, down, deliver: (ev, from, now = 5000) => handler?.(ev, from, now) };
}

describe("a guest's Dread on the host", () => {
  it('panics the host men within 26 m of the guest and not those 40 m off', () => {
    const host = side(true, 'host', new THREE.Vector3(0, 0, 0));
    host.deliver({ t: 'implant', kind: 'dread', at: [0, 0, 0], slot: 1 }, 'g1');
    expect(host.husks[0]!.stagger).toBe(3.5);
    expect(host.husks[1]!.stagger).toBeUndefined();
    expect(host.feeds.some(f => f.includes('GuestBravo') && f.includes('Dread') && f.includes('1 panicked'))).toBe(true);
    expect(host.relayed).toHaveLength(1);
  });

  it('reaches 35% further with the Compliance 2pc the guest names', () => {
    const host = side(true, 'host', new THREE.Vector3(0, 0, 0));
    host.husks[1]!.position.set(30, 0, 0);
    host.deliver({ t: 'implant', kind: 'dread', at: [0, 0, 0], slot: 1 }, 'g1', 5000);
    expect(host.husks[1]!.stagger).toBeUndefined();
    host.deliver({ t: 'implant', kind: 'dread', at: [0, 0, 0], comm2: 1, slot: 1 }, 'g1', 9000);
    expect(host.husks[1]!.stagger).toBe(3.5);
  });

  it('refuses a Dread from nowhere near the guest, or from a downed one, and does not relay it', () => {
    const host = side(true, 'host', new THREE.Vector3(0, 0, 0));
    host.deliver({ t: 'implant', kind: 'dread', at: [40, 0, 0], slot: 1 }, 'g1', 5000);
    expect(host.husks[1]!.stagger).toBeUndefined();
    host.down.value = true;
    host.deliver({ t: 'implant', kind: 'dread', at: [0, 0, 0], slot: 1 }, 'g1', 9000);
    expect(host.husks[0]!.stagger).toBeUndefined();
    expect(host.relayed).toHaveLength(0);
  });

  it('does not touch a guest screen own enemies: another guest only draws it', () => {
    const other = side(false, 'g2');
    other.deliver({ t: 'implant', kind: 'dread', at: [0, 0, 0], slot: 1 }, 'host', 5000);
    expect(other.husks[0]!.stagger).toBeUndefined();
    expect((other.ctx.render as unknown as { sweep: unknown }).sweep).toHaveBeenCalled();
  });
});

describe("a guest's Decoy on the host", () => {
  it('stands a real hologram, owned by the guest, that host enemies pick and damage', () => {
    const host = side(true, 'host', new THREE.Vector3(0, 0, 0));
    host.deliver({ t: 'implant', kind: 'decoy', at: [5, 0, 0], duration: 10, volatile: false, yaw: 1, slot: 1 }, 'g1');
    const registry = host.ctx.decoys!;
    expect(registry.count).toBe(1);
    expect(registry.list[0]!.owner).toBe('g1');
    // A host enemy 8 m off takes it for the player, and its blows land on the hologram.
    const picked = registry.pick(host.husks[0]!.position)!;
    expect(picked).toBe(registry.list[0]!.proxy);
    picked.takeDamage({ amount: 50, type: 'bullet', source: 'rifle' } as never);
    expect(host.decoy.clones[0]!.hp).toBe(130);
    // It lives on the host whether or not the host has the chip fitted: stepped by `stepRemote`, gone at 0 HP.
    host.decoy.update(0.1);
    expect(host.decoy.clones).toHaveLength(1);
    host.decoy.clones[0]!.hp = 0;
    host.decoy.stepRemote(0.016);
    expect(registry.count).toBe(0);
  });

  it("never puts the host's own chip drop or death through the guest's hologram", () => {
    const host = side(true, 'host', new THREE.Vector3(0, 0, 0));
    host.deliver({ t: 'implant', kind: 'decoy', at: [5, 0, 0], duration: 10, volatile: false, slot: 1 }, 'g1');
    host.decoy.drop();
    expect(host.decoy.clones).toHaveLength(1);
    host.decoy.reset();
    expect(host.decoy.clones).toHaveLength(0);
  });

  it('keeps one cast at most two holograms (the Phantom twin) and replaces a guest\'s older ones', () => {
    const host = side(true, 'host', new THREE.Vector3(0, 0, 0));
    host.deliver({ t: 'implant', kind: 'decoy', at: [5, 0, 0], duration: 10, volatile: false, twin: [5, 0, 3], slot: 1 }, 'g1', 5000);
    expect(host.decoy.clones).toHaveLength(2);
    host.deliver({ t: 'implant', kind: 'decoy', at: [4, 0, 0], duration: 10, volatile: false, slot: 1 }, 'g1', 9000);
    expect(host.decoy.clones).toHaveLength(1);
  });

  it('refuses a hologram far from the guest, a twin far from the guest, a huge time, and a flood', () => {
    const host = side(true, 'host', new THREE.Vector3(0, 0, 0));
    host.deliver({ t: 'implant', kind: 'decoy', at: [60, 0, 0], duration: 10, volatile: false, slot: 1 }, 'g1', 5000);
    host.deliver({ t: 'implant', kind: 'decoy', at: [5, 0, 0], duration: 10, volatile: false, twin: [90, 0, 0], slot: 1 }, 'g1', 7000);
    host.deliver({ t: 'implant', kind: 'decoy', at: [5, 0, 0], duration: 9999, volatile: false, slot: 1 }, 'g1', 9000);
    expect(host.decoy.clones).toHaveLength(0);
    expect(host.relayed).toHaveLength(0);
    host.deliver({ t: 'implant', kind: 'decoy', at: [5, 0, 0], duration: 20, volatile: false, slot: 1 }, 'g1', 11000);
    expect(host.decoy.clones[0]!.remaining).toBe(10); // held to the chip's own time
    host.deliver({ t: 'implant', kind: 'decoy', at: [5, 0, 0], duration: 10, volatile: false, slot: 1 }, 'g1', 11200);
    expect(host.relayed).toHaveLength(1); // the second, 200 ms later, is a flood
  });
});

describe("a guest's Bulwark on the host", () => {
  const front = new THREE.Vector3(0, 1.2, 6);
  const behind = new THREE.Vector3(0, 1.1, 0);

  it("stops a host enemy's round aimed at the guest, and the wall pays for it", () => {
    const host = side(true, 'host', new THREE.Vector3(0, 0, 0));
    // The wall stands 3.2 m ahead of the guest, its face turned toward +z (yaw 0), where the enemy is.
    host.deliver({ t: 'implant', kind: 'bulwark', at: [0, 0, 3.2], yaw: 0, hp: 600, duration: 12, slot: 1 }, 'g1');
    expect(host.bulwark.walls).toHaveLength(1);
    expect(host.bulwark.walls[0]!.owner).toBe('g1');
    const out = new THREE.Vector3();
    expect(host.ctx.shields!.clip(front, behind, 40, out)).toBe(true);
    expect(host.bulwark.walls[0]!.hp).toBe(560);
    expect(out.z).toBeCloseTo(3.32, 1); // 0.12 m in front of the face
    // The guest's side of the wall is the back: a round from behind goes through, as a teammate's fire does.
    expect(host.ctx.shields!.clip(behind, front, 40, out)).toBe(false);
  });

  it('is one wall per guest, stepped on the host fitted or not, and gone at 0 HP', () => {
    const host = side(true, 'host', new THREE.Vector3(0, 0, 0));
    host.deliver({ t: 'implant', kind: 'bulwark', at: [0, 0, 3.2], yaw: 0, hp: 600, duration: 12, slot: 1 }, 'g1', 5000);
    host.deliver({ t: 'implant', kind: 'bulwark', at: [2, 0, 3.2], yaw: 0, hp: 600, duration: 12, slot: 1 }, 'g1', 9000);
    expect(host.bulwark.walls).toHaveLength(1);
    host.bulwark.walls[0]!.hp = 0;
    host.bulwark.stepRemote(0.016);
    expect(host.bulwark.walls).toHaveLength(0);
  });

  it('holds a forged wall to the chip: a wall far from the guest is refused; hp and time are clamped (Rampart 2pc at most)', () => {
    const host = side(true, 'host', new THREE.Vector3(0, 0, 0));
    host.deliver({ t: 'implant', kind: 'bulwark', at: [70, 0, 3.2], yaw: 0, hp: 600, duration: 12, slot: 1 }, 'g1', 5000);
    host.deliver({ t: 'implant', kind: 'bulwark', at: [0, 0, 3.2], yaw: 0, hp: 99999, duration: 12, slot: 1 }, 'g1', 7000);
    expect(host.bulwark.walls).toHaveLength(0);
    host.deliver({ t: 'implant', kind: 'bulwark', at: [0, 0, 3.2], yaw: 0, hp: 1500, duration: 900, slot: 1 }, 'g1', 9000);
    expect(host.bulwark.walls[0]!.hp).toBe(750);
    expect(host.bulwark.walls[0]!.remaining).toBe(12);
  });
});

describe('what every screen draws', () => {
  it('the host tells guests of a hologram and a wall, and when each is gone; a guest draws and removes them', () => {
    const host = side(true, 'host', new THREE.Vector3(0, 0, 0));
    const guest = side(false, 'g2');
    host.deliver({ t: 'implant', kind: 'decoy', at: [5, 0, 0], duration: 10, volatile: false, yaw: 0.5, slot: 1 }, 'g1', 5000);
    host.deliver({ t: 'implant', kind: 'bulwark', at: [0, 0, 3.2], yaw: 0, hp: 600, duration: 12, slot: 1 }, 'g1', 9000);
    host.mod.update(10000);
    const props = host.sent.filter(e => e.kind === 'prop');
    expect(props.map(p => p.kind === 'prop' && p.what).sort()).toEqual(['decoy', 'wall']);
    for (const p of props) guest.deliver(p, 'host', 10001);
    expect(guest.scene.children).toHaveLength(2);
    // Nothing said twice until the repeat.
    host.sent.length = 0;
    host.mod.update(10100);
    expect(host.sent).toHaveLength(0);
    // The hologram breaks on the host: guests are told, and take it down.
    host.decoy.clones[0]!.hp = 0;
    host.decoy.stepRemote(0.016);
    host.mod.update(10200);
    const off = host.sent.filter(e => e.kind === 'prop' && e.off === 1);
    expect(off).toHaveLength(1);
    guest.deliver(off[0]!, 'host', 10201);
    expect(guest.scene.children).toHaveLength(1);
    // And the host's own cast is on every screen the same way.
    host.decoy.spawnAt(new THREE.Vector3(1, 0, 1), 0, false);
    host.sent.length = 0;
    host.mod.update(10300);
    expect(host.sent.filter(e => e.kind === 'prop' && !e.off)).toHaveLength(1);
  });

  it('a guest drops a prop the host stopped repeating once its time is up, and a guest never makes one on the host', () => {
    const guest = side(false, 'g2');
    guest.deliver({ t: 'implant', kind: 'prop', id: 4, what: 'decoy', at: [1, 0, 1], yaw: 0, left: 2, slot: 0 }, 'host', 1000);
    expect(guest.scene.children).toHaveLength(1);
    guest.mod.update(1000);
    for (let t = 1000; t <= 4000; t += 100) guest.mod.update(t);
    expect(guest.scene.children).toHaveLength(0);
    const host = side(true, 'host', new THREE.Vector3(0, 0, 0));
    host.deliver({ t: 'implant', kind: 'prop', id: 9, what: 'wall', at: [0, 0, 0], yaw: 0, left: 5, slot: 1 }, 'g1');
    expect(host.scene.children).toHaveLength(0);
    expect(host.relayed).toHaveLength(0);
  });
});

describe('a hologram in reach is who the host swings at', () => {
  it('melee tests the hologram alone, not the players', () => {
    const everyone = [{}, {}];
    const world = { hostPlayers: () => everyone };
    const mk = (decoy: boolean) => ({ cosmetic: false, player: { decoy }, ctx: { coop: { world } } }) as never;
    expect(everyPlayer(mk(false))).toBe(everyone);
    expect(everyPlayer(mk(true))).toBeNull();
  });
});
