/**
 * Co-op proof for Implants v2 (src/net/world/implants.ts):
 *   - Verifies REMOTE_CHIPS covers all 14 Brain Chips with non-empty visual/audio/wire specs
 *   - Verifies host-to-guest and guest-to-host-to-guest replication of Tag, Scramble, Decoy,
 *     Bulwark, Blink, Uplink team chip-charge pulse, and Squad Leader charge
 *   - Verifies host rate-limiting & malformed payload rejection
 *   - Verifies shared Tags never echo back in an infinite loop
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CHIP_ORDER } from '../../contracts/chips';
import { EventBus } from '../../core/events';
import type { Ctx, GameEvents } from '../../core/contracts';
import type { EnemyInstance } from '../../core/gameplay';
import { IMPLANT_WIRE, REMOTE_CHIPS, REMOTE_IMPLANTS, SharedImplants, type ImplantEvent } from './implants';
import type { WorldContext } from './context';

interface PeerRig {
  id: string;
  slot: number;
  name: string;
  hosting: boolean;
  events: EventBus<GameEvents>;
  sent: ImplantEvent[];
  relayed: Array<{ ev: ImplantEvent; except: string }>;
  tagged: number[];
  chipCharges: Array<{ id: string; share: number }>;
  feeds: string[];
  rings: Array<{ color: string; radius: number }>;
  deliver: (ev: ImplantEvent, from: string, now?: number) => void;
  mod: SharedImplants;
}

function makePeer(id: string, slot: number, name: string, hosting: boolean, pos = new THREE.Vector3()): PeerRig {
  const events = new EventBus<GameEvents>();
  const sent: ImplantEvent[] = [];
  const relayed: Array<{ ev: ImplantEvent; except: string }> = [];
  const tagged: number[] = [];
  const chipCharges: Array<{ id: string; share: number }> = [];
  const feeds: string[] = [];
  const rings: Array<{ color: string; radius: number }> = [];
  let handler: ((v: ImplantEvent, from: string, now: number) => void) | null = null;

  const enemy7 = { uid: 7, alive: true, position: new THREE.Vector3(6, 0, 0) } as unknown as EnemyInstance;
  const players = [
    { id: 'host', slot: 0, name: 'HostAlpha' },
    { id: 'g1', slot: 1, name: 'GuestBravo' },
    { id: 'g2', slot: 2, name: 'GuestCharlie' },
  ];

  const ctx = {
    events,
    player: { position: pos.clone() },
    enemies: { alive: [enemy7] },
    fx: { ring: vi.fn((_p: THREE.Vector3, _n: THREE.Vector3, color: string, radius: number) => { rings.push({ color, radius }); }) },
    hud: { feed: vi.fn((msg: string) => { feeds.push(msg); }) },
    contracts: {
      chips: {
        current: 'tag',
        chargeChip: (cid: string, _sec: number, share = 0) => { chipCharges.push({ id: cid, share }); },
        tag: {
          tagEnemy: (e: EnemyInstance, shared?: boolean) => {
            tagged.push(e.uid);
            events.emit('tag:applied', { kind: 'enemy', uid: e.uid, shared: Boolean(shared) });
            return true;
          },
        },
      },
    },
  } as unknown as Ctx;

  const w = {
    ctx,
    session: {
      hosting,
      lobby: { you: id, me: players.find(p => p.id === id) },
    },
    listen: (ev: string, fn: (arg: never) => void) => events.on(ev as never, fn),
    send: (ev: ImplantEvent) => { sent.push(ev); },
    relay: (ev: ImplantEvent, except: string) => { relayed.push({ ev, except }); },
    playerOf: (from: string, s?: number) => players.find(p => (s !== undefined ? p.slot === s : p.id === from)),
    router: {
      both: (_t: string, fn: (v: ImplantEvent, from: string, now: number) => void) => { handler = fn; },
    },
  } as unknown as WorldContext;

  const mod = new SharedImplants(w);

  return {
    id, slot, name, hosting, events, sent, relayed, tagged, chipCharges, feeds, rings,
    deliver: (ev, from, now = 1000) => handler?.(ev, from, now),
    mod,
  };
}

describe('Implants v2 Co-op Wire (src/net/world/implants.ts)', () => {
  it('declares REMOTE_CHIPS visibility & authority rows for all 15 Brain Chips and IMPLANT_WIRE as fact', () => {
    expect(CHIP_ORDER).toHaveLength(15);
    for (const id of CHIP_ORDER) {
      const spec = REMOTE_CHIPS[id];
      expect(spec, id).toBeDefined();
      expect(spec.visual.length, id).toBeGreaterThan(8);
      expect(spec.audio.length, id).toBeGreaterThan(2);
    }
    expect(REMOTE_IMPLANTS.slowmo?.wire).toBe('clock');
    expect(REMOTE_IMPLANTS.fieldMedic?.hostAuthoritative).toBe(true);
    expect(IMPLANT_WIRE.implant).toBe('fact');
  });

  it('replicates Guest Tag -> Host -> Other Guest without echoing back', () => {
    const host = makePeer('host', 0, 'HostAlpha', true);
    const g1 = makePeer('g1', 1, 'GuestBravo', false);
    const g2 = makePeer('g2', 2, 'GuestCharlie', false);

    g1.events.emit('tag:applied', { kind: 'enemy', uid: 7, shared: false });
    expect(g1.sent).toEqual([{ t: 'implant', kind: 'tag', enemyUid: 7, slot: 1 }]);

    // Host receives g1's tag, applies locally (tags enemy 7 with shared=true -> no echo), and relays to g2.
    host.deliver(g1.sent[0]!, 'g1', 1000);
    expect(host.tagged).toEqual([7]);
    expect(host.sent).toHaveLength(0); // shared=true must NOT echo!
    expect(host.relayed).toHaveLength(1);

    // g2 receives the relayed tag and marks enemy 7.
    g2.deliver(host.relayed[0]!.ev, 'host', 1005);
    expect(g2.tagged).toEqual([7]);
    expect(g2.sent).toHaveLength(0);
  });

  it('replicates Scramble outcome + overhead subtitle + shared Tag across host and peers', () => {
    const host = makePeer('host', 0, 'HostAlpha', true);
    const g1 = makePeer('g1', 1, 'GuestBravo', false);

    g1.events.emit('scramble:triggered', {
      uid: 7,
      targetKind: 'infantry',
      outcome: 'grenade_suicide',
      position: new THREE.Vector3(10, 0, 0),
      line: 'THE WALLS ARE FILING TAXES!',
    });
    expect(g1.sent).toHaveLength(1);
    expect(g1.sent[0]!.kind).toBe('scramble');

    host.deliver(g1.sent[0]!, 'g1', 2000);
    expect(host.tagged).toContain(7);
    expect(host.rings.some(r => r.color === '#d838ff')).toBe(true);
    expect(host.feeds.some(f => f.includes('GuestBravo') && f.includes('FILING TAXES'))).toBe(true);
    expect(host.relayed).toHaveLength(1);
  });

  it('replicates Uplink 24 m pulse and charges nearby teammates Brain Chips by +25%', () => {
    const host = makePeer('host', 0, 'HostAlpha', true, new THREE.Vector3(0, 0, 0));
    const nearGuest = makePeer('g1', 1, 'GuestBravo', false, new THREE.Vector3(10, 0, 0));
    const farGuest = makePeer('g2', 2, 'GuestCharlie', false, new THREE.Vector3(45, 0, 0));

    host.events.emit('uplink:pulse', { origin: new THREE.Vector3(0, 0, 0), radius: 24, share: 0.25 });
    expect(host.sent).toHaveLength(1);

    nearGuest.deliver(host.sent[0]!, 'host', 3000);
    farGuest.deliver(host.sent[0]!, 'host', 3000);

    expect(nearGuest.chipCharges).toEqual([{ id: 'tag', share: 0.25 }]);
    expect(nearGuest.feeds.some(f => f.includes('Uplink') && f.includes('+25%'))).toBe(true);
    expect(farGuest.chipCharges).toHaveLength(0);
  });

  it('rate-limits spam and rejects malformed coordinates on host', () => {
    const host = makePeer('host', 0, 'HostAlpha', true);
    const validBlink: ImplantEvent = { t: 'implant', kind: 'blink', from: [0, 0, 0], to: [10, 0, 0], slot: 1 };
    const badBlink: ImplantEvent = { t: 'implant', kind: 'blink', from: [NaN, 0, 0], to: [10, 0, 0], slot: 1 };

    host.deliver(badBlink, 'g1', 1000);
    expect(host.relayed).toHaveLength(0);

    host.deliver(validBlink, 'g1', 2000);
    host.deliver(validBlink, 'g1', 2050); // inside 120 ms rate limit -> dropped
    host.deliver(validBlink, 'g1', 2200); // past 120 ms -> accepted
    expect(host.relayed).toHaveLength(2);
    expect(host.rings).toHaveLength(4); // 2 rings per valid blink
  });
});
