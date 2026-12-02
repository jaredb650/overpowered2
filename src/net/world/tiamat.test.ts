/**
 * TIAMAT's co-op module (tiamat.ts), host and guest each with a stand-in world: generations (deploy, recall, death, a late
 * or reordered or repeated packet), the pose buffer, a late joiner's catch-up, a guest's shots (checked, rewound, applied
 * once) and [E] TALK (reach, floods, one answer at a time), and blending two poses.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createPoseState, OP, POSE_FLAG, TiamatTap, tiamatBuilt, type TiamatPoseState } from '../../allies/tiamat/presentation';
import { TIAMAT_LINES } from '../../allies/tiamat/lines';
import { ClaimValidator } from '../authority';
import { Router } from './router';
import { blendPose, TiamatNet, type TiamatEvent } from './tiamat';
import { encodePose, POSE_MOST_BYTES } from './tiamatWire';
import { SIDE } from './sideList';

type Sent = { event: TiamatEvent; to?: string; except?: string };

function world(hosting: boolean, callIns: Record<string, unknown>) {
  const sent: Sent[] = [];
  const sides = new Map<number, (bytes: Uint8Array, now: number) => void>();
  const sideOut: Uint8Array[] = [];
  const lives = new Map<string, { down: boolean }>();
  const remotes = new Map<string, { eye: THREE.Vector3; char: { root: { position: THREE.Vector3 } } }>();
  const ctx = {
    time: { dt: 1 / 60, elapsed: 0 },
    player: { position: new THREE.Vector3() },
    hud: { feed: vi.fn() },
    progression: { callInsManager: callIns },
    events: { on: () => () => {} },
  };
  const w = {
    ctx, hosting, ready: true, router: new Router(), validator: new ClaimValidator(),
    session: { remotes, lobby: { players: [] } },
    send: (event: TiamatEvent, to?: string) => sent.push({ event, to }),
    relay: (event: TiamatEvent, except: string) => sent.push({ event, except }),
    sideBytes: (kind: number, handler: (bytes: Uint8Array, now: number) => void) => sides.set(kind, handler),
    sendSideBytes: (_kind: number, payload: Uint8Array) => { sideOut.push(payload.slice()); return 1; },
    listen: () => {},
    life: (id: string) => lives.get(id) ?? { down: false },
    sender: (id: string) => remotes.get(id) ?? null,
  };
  return { w, sent, sides, sideOut, lives, remotes, ctx };
}

function fakeAlly() {
  const said: ((line: { id: string; kind: string }, sub: string | null) => void)[] = [];
  const ctx = { time: { elapsed: 0 }, player: { position: new THREE.Vector3(0, 0, 50) }, camera: { addTrauma() {} },
    fx: { sparks: vi.fn(), explosion: vi.fn() }, audio: { play: vi.fn(), startLoop: vi.fn(() => ({ alive: true, setVolume() {}, setPitch() {}, setPosition() {}, stop() {} })) }, render: { lights: { flash() {} } } };
  let answering = 0;
  const ally = {
    presenter: null as unknown,
    tap: new TiamatTap(ctx as never),
    deployed: false, alive: false,
    position: new THREE.Vector3(), yaw: 0, health: 6500, maxHealth: 6500,
    status: { action: 'none' },
    radio: {
      earshot: null as unknown, talkLookFrom: null as unknown,
      onSaid: (fn: (typeof said)[number]) => { said.push(fn); return () => {}; },
      talk: { answerFor: vi.fn((order: boolean) => {
        if (answering > 0 && !order) return null;
        answering = 1;
        const line = TIAMAT_LINES.find(l => l.kind === 'talk_calm')!;
        for (const fn of said) fn(line, null);
        return line;
      }), done: () => { answering = 0; } },
    },
    fillPose(out: TiamatPoseState) { out.x = this.position.x; out.y = this.position.y; out.z = this.position.z; out.yaw = this.yaw; out.hp = this.health; out.maxHp = this.maxHealth; out.flags = POSE_FLAG.alive; return out; },
    applyRemoteShot: vi.fn((origin: THREE.Vector3, dir: THREE.Vector3) => {
      // A target 2 m wide at his place: a weak spot.
      const to = ally.position.clone().sub(origin);
      const along = to.dot(dir);
      const off = to.clone().sub(dir.clone().multiplyScalar(along)).length();
      if (along <= 0 || off > 1) return null;
      ally.health -= 25;
      ally.tap.ctx.fx.sparks(ally.position, dir, 12);
      return 'weak' as const;
    }),
    applyRemoteBlast: vi.fn(),
    canCatch: true,
    catchRemoteRocket: vi.fn(function (this: { canCatch: boolean }) { return this.canCatch; }),
    say: (id: string) => { const line = TIAMAT_LINES.find(l => l.id === id)!; for (const fn of said) fn(line, null); },
  };
  return ally;
}

function fakePuppet() {
  return {
    shown: false, position: new THREE.Vector3(), yaw: 0, hp: 0, maxHp: 6500,
    show: vi.fn(function (this: { shown: boolean }) { this.shown = true; }),
    hide: vi.fn(function (this: { shown: boolean }) { this.shown = false; }),
    present: vi.fn(), update: vi.fn(),
    ops: { play: vi.fn(), stopLoops: vi.fn(), liveLoops: 0, counts: {} },
    radio: { sayLine: vi.fn(), talk: { ask: null as unknown } },
    orb: vi.fn(), orbEnd: vi.fn(), carry: vi.fn(), release: vi.fn(),
    onShot: null as unknown, onBlast: null as unknown,
  };
}

function hostSide() {
  const ally = fakeAlly();
  const vehicles = { wreckId: () => 7, guestWreck: () => null };
  const targeting = { hostPlayers: () => [{ position: new THREE.Vector3(0, 0, 100) }] };
  const s = world(true, { tiamatIfBuilt: ally });
  const net = new TiamatNet(s.w as never, vehicles as never, targeting as never);
  return { ...s, ally, net };
}

function guestSide(wrecks: Map<number, unknown> = new Map()) {
  const puppet = fakePuppet();
  const vehicles = { wreckId: () => 0, guestWreck: (wid: number) => wrecks.get(wid) ?? null };
  const s = world(false, { tiamatPuppet: () => puppet });
  const net = new TiamatNet(s.w as never, vehicles as never, { hostPlayers: () => null } as never);
  const deliver = (event: TiamatEvent) => s.w.router.dispatch(event as never, 'host', false, 0);
  const pose = (gen: number, at: number, x = 0) => {
    const state = createPoseState();
    state.x = x; state.maxHp = 6500; state.hp = 6000; state.flags = POSE_FLAG.alive;
    const buffer = new ArrayBuffer(POSE_MOST_BYTES);
    const end = encodePose(state, { gen, seq: at & 0xffff, at }, new DataView(buffer), 0);
    s.sides.get(SIDE.tiamat)!(new Uint8Array(buffer, 0, end), at);
  };
  return { ...s, puppet, net, deliver, pose };
}

const of = <T extends TiamatEvent['t']>(sent: Sent[], t: T) => sent.filter(s => s.event.t === t) as (Sent & { event: Extract<TiamatEvent, { t: T }> })[];

describe('TIAMAT on the host', () => {
  it('attaches to him as he is built, so his first deploy is recorded and told under generation 1', () => {
    const { ally, net, sent } = hostSide();
    tiamatBuilt.hook?.(ally);
    expect(ally.presenter).toBe(net);
    expect(ally.tap.on).toBe(true);
    ally.deployed = ally.alive = true;
    net.lifecycle('deploy', false);
    ally.tap.ctx.fx.sparks(new THREE.Vector3(), new THREE.Vector3(0, 1, 0), 5);
    ally.say(TIAMAT_LINES.find(l => l.kind === 'deploy')!.id);
    net.update(1000);
    expect(of(sent, 'tlife')[0]!.event).toMatchObject({ op: 'dep', g: 1 });
    expect(of(sent, 'tsay')[0]!.event.g).toBe(1);
    expect(of(sent, 'tfx')[0]!.event).toMatchObject({ g: 1, l: [[0, [0, 0, 0], [0, 1, 0], 5]] });
    net.dispose();
    expect(tiamatBuilt.hook).toBeNull();
  });

  it('sends his pose 20 times a second, and nothing once he is recalled; a redeploy is a new generation', () => {
    const { ally, net, sent, sideOut } = hostSide();
    net.update(0);
    ally.deployed = ally.alive = true;
    net.lifecycle('deploy', false);
    for (let t = 0; t <= 1000; t += 10) net.update(t);
    expect(sideOut.length).toBeGreaterThanOrEqual(20);
    expect(sideOut.length).toBeLessThanOrEqual(21);
    expect(sideOut[0]!.byteLength).toBe(76);
    ally.deployed = ally.alive = false;
    net.lifecycle('recall', false);
    const n = sideOut.length;
    for (let t = 1000; t <= 2000; t += 10) net.update(t);
    expect(sideOut.length).toBe(n);
    ally.deployed = ally.alive = true;
    net.lifecycle('deploy', false);
    expect(of(sent, 'tlife').map(s => [s.event.op, s.event.g])).toEqual([['dep', 1], ['rec', 1], ['dep', 2]]);
  });

  it('catches up a late player: the deploy as it stands (silently) and the loops still going', () => {
    const { ally, net, sent } = hostSide();
    net.update(0);
    ally.deployed = ally.alive = true;
    net.lifecycle('deploy', false);
    ally.tap.ctx.audio.startLoop('lance_beam_loop', {});
    net.update(10);
    sent.length = 0;
    net.catchUp('late');
    expect(sent.map(s => [s.event.t, s.to])).toEqual([['tlife', 'late'], ['tloop', 'late']]);
    expect(of(sent, 'tlife')[0]!.event).toMatchObject({ op: 'dep', s: 1, g: 1 });
    expect(of(sent, 'tloop')[0]!.event.l).toEqual([[OP.loopStart, 1, 'lance_beam_loop', []]]);
  });

  function shooting() {
    const h = hostSide();
    h.net.update(0);
    h.ally.deployed = h.ally.alive = true;
    h.net.lifecycle('deploy', false);
    h.remotes.set('g1', { eye: new THREE.Vector3(0, 1.6, 20), char: { root: { position: new THREE.Vector3(0, 0, 20) } }, seat: 1, player: { slot: 2 } } as never);
    const shot = (n: number, extra: Partial<Extract<TiamatEvent, { t: 'tshot' }>> = {}, now = 100) => h.w.router.dispatch(
      { t: 'tshot', g: 1, n, at: 0, o: [0, 0, 20], d: [0, 0, -1], m: 100, a: 25, s: 'smg', ...extra } as never, 'g1', true, now);
    return { ...h, shot };
  }

  it('applies a guest\'s shot once, books its damage to them, and sends its sparks to everyone but the shooter', () => {
    const { ally, net, sent, shot } = shooting();
    sent.length = 0;
    shot(1);
    shot(1); // the same shot again
    expect(ally.applyRemoteShot).toHaveBeenCalledTimes(1);
    expect(net.books.shotsApplied.weak).toBe(1);
    expect(net.books.shotsRefused).toEqual({ replay: 1 });
    expect(net.books.damageBy).toEqual({ g1: 25 });
    expect(of(sent, 'tfx')[0]).toMatchObject({ except: 'g1' });
  });

  it('moves the shot back to where he stood when the guest saw him (he has walked 3 m since)', () => {
    const { ally, net, shot } = shooting();
    for (let t = 0; t <= 300; t += 50) net.update(t); // he stood at x 0 from 0 ms to 300 ms
    ally.position.set(3, 0, 0);
    net.update(400);
    net.update(450);
    // The guest saw him at x 0 at host time 250 and shot straight at him there: a hit, not a miss behind his back.
    shot(2, { at: 250 }, 450);
    expect(net.books.shotsApplied.weak).toBe(1);
    const origin = (ally.applyRemoteShot.mock.calls[0]![0] as THREE.Vector3);
    expect(origin.x).toBeCloseTo(3);
    // Seen now (at 450), the same ray passes beside him.
    shot(3, { at: 450 }, 450);
    expect(net.books.shotsApplied.miss).toBe(1);
  });

  it('refuses a shot on an old generation, from a downed player, from far off the shooter\'s eye, and a malformed one', () => {
    const { net, lives, shot } = shooting();
    shot(4, { g: 9 });
    shot(5, { o: [0, 1.6, 80] });
    shot(6, { a: -5 });
    lives.set('g1', { down: true });
    shot(7);
    expect(net.books.shotsRefused).toEqual({ gen: 1, eye: 1, shape: 1, down: 1 });
    expect(net.books.shotsApplied.weak).toBe(0);
  });

  it('a guest\'s rocket that reached him has one outcome: caught when he can (every screen retires it), else it hits him', () => {
    const { ally, net, sent, shot } = shooting();
    sent.length = 0;
    shot(10, { rk: 77, o: [0, 1, 1], a: 220, s: 'rocket' });
    expect(ally.catchRemoteRocket).toHaveBeenCalledTimes(1);
    expect(of(sent, 'tcue').map(s => [s.event.k, s.event.i, s.event.sl])).toEqual([['rkt', 77, 2]]);
    // His own scan catching the host's copy of the same rocket (seat 1 here, so key 1 << 16 | 77) is the same rocket.
    net.rocketTaken((1 << 16) | 77, new THREE.Vector3());
    expect(net.books.rocketsCaught).toBe(1);
    expect(net.books.rocketsLate).toBe(1);
    expect(net.books.rocketsCaught).toBe(1);
    // The same rocket's word again (a late copy): nothing more.
    shot(11, { rk: 77, o: [0, 1, 1], a: 220, s: 'rocket' });
    expect(net.books.rocketsLate).toBe(2);
    expect(ally.catchRemoteRocket).toHaveBeenCalledTimes(1);
    // He cannot catch the next: it goes off on him (a blast on every screen, its damage booked to the shooter).
    ally.canCatch = false;
    shot(12, { rk: 78, o: [0, 1, 1], a: 220, s: 'rocket' });
    expect(ally.applyRemoteBlast).toHaveBeenCalledTimes(1);
    expect(of(sent, 'tcue').at(-1)!.event).toMatchObject({ k: 'rkt', i: 78 });
    expect(of(sent, 'tfx').length).toBeGreaterThan(0);
  });

  it('answers a guest\'s [E] TALK in reach, once at a time; refuses far, flooding or old ones', () => {
    const h = hostSide();
    h.net.update(0);
    h.ally.deployed = h.ally.alive = true;
    h.net.lifecycle('deploy', false);
    h.remotes.set('near', { eye: new THREE.Vector3(0, 1.6, 4), char: { root: { position: new THREE.Vector3(0, 0, 4) } } });
    h.remotes.set('near2', { eye: new THREE.Vector3(3, 1.6, 3), char: { root: { position: new THREE.Vector3(3, 0, 3) } } });
    h.remotes.set('far', { eye: new THREE.Vector3(0, 1.6, 40), char: { root: { position: new THREE.Vector3(0, 0, 40) } } });
    const talk = (from: string, r: number, now: number, g = 1) => h.w.router.dispatch({ t: 'ttalk', g, r } as never, from, true, now);
    // Two at once: one answer, the other is busy (his answer is still running).
    talk('near', 1, 1000);
    talk('near2', 1, 1000);
    talk('near', 2, 1100);
    talk('far', 1, 2000);
    talk('near2', 2, 3000, 7);
    expect(h.net.books.talkAnswered).toBe(1);
    expect(h.net.books.talkRefused).toEqual({ busy: 1, flood: 1, reach: 1, gen: 1 });
    expect(of(h.sent, 'tsay').length).toBe(1);
    // He looks at the guest he is answering.
    expect((h.ally.radio.talkLookFrom as () => THREE.Vector3 | null)()?.z).toBeCloseTo(4);
  });

  it('picks lines for a guest in earshot while the host player is out of it', () => {
    const { ally, net } = hostSide();
    net.update(0);
    const earshot = ally.radio.earshot as (p: THREE.Vector3) => boolean;
    expect(earshot(new THREE.Vector3(0, 0, 0))).toBe(true); // the guest stands at z 100, the host far away
    expect(earshot(new THREE.Vector3(0, 0, 400))).toBe(false);
  });
});

describe('TIAMAT on a guest', () => {
  it('draws him from a deploy, plays his effects and lines, and puts him away on recall with nothing after', () => {
    const g = guestSide();
    g.deliver({ t: 'tlife', g: 1, op: 'dep', p: [1, 2, 3], yaw: 0, hp: 6500, max: 6500 });
    expect(g.puppet.shown).toBe(true);
    expect(g.ctx.hud.feed).toHaveBeenCalledTimes(1);
    g.deliver({ t: 'tfx', g: 1, l: [[0, [0, 0, 0], [0, 1, 0], 3]] });
    g.deliver({ t: 'tsay', g: 1, id: TIAMAT_LINES[0]!.id });
    expect(g.puppet.ops.play).toHaveBeenCalledTimes(1);
    expect(g.puppet.radio.sayLine).toHaveBeenCalledTimes(1);
    g.deliver({ t: 'tlife', g: 1, op: 'rec', p: [1, 2, 3], yaw: 0, hp: 6500, max: 6500 });
    expect(g.puppet.shown).toBe(false);
    // Late news of the closed deploy draws nothing and does not bring him back.
    g.deliver({ t: 'tfx', g: 1, l: [[0, [0, 0, 0], [0, 1, 0], 3]] });
    g.pose(1, 5000);
    g.deliver({ t: 'tlife', g: 1, op: 'dep', p: [1, 2, 3], yaw: 0, hp: 6500, max: 6500 });
    expect(g.puppet.shown).toBe(false);
    expect(g.puppet.ops.play).toHaveBeenCalledTimes(1);
    expect(g.net.books.posesOld).toBe(1);
  });

  it('a pose that arrives before its deploy opens the deploy; poses out of order or twice are kept once, in order', () => {
    const g = guestSide();
    g.pose(3, 1000, 0);
    expect(g.puppet.shown).toBe(true);
    expect(g.net.gen).toBe(3);
    g.pose(3, 1100, 2);
    g.pose(3, 1050, 1); // late, still in time
    g.pose(3, 1050, 1); // a repeat
    expect(g.net.books.posesIn).toBe(3);
    expect(g.net.books.posesOld).toBe(1);
    // A deploy then arrives for it: no second show, just the news.
    g.deliver({ t: 'tlife', g: 3, op: 'dep', p: [0, 0, 0], yaw: 0, hp: 6500, max: 6500 });
    expect(g.puppet.show).toHaveBeenCalledTimes(1);
    // The puppet is drawn between the states.
    for (let t = 0; t < 30; t++) g.net.update(1100 + t * 16);
    expect(g.puppet.present).toHaveBeenCalled();
    const drawn = (g.puppet.present.mock.calls.at(-1)![0] as TiamatPoseState);
    expect(drawn.x).toBeGreaterThanOrEqual(0);
    expect(drawn.x).toBeLessThanOrEqual(2.3);
  });

  it('a newer generation replaces an older one; an older one never comes back', () => {
    const g = guestSide();
    g.deliver({ t: 'tlife', g: 1, op: 'dep', p: [0, 0, 0], yaw: 0, hp: 1, max: 6500 });
    g.pose(2, 100);
    expect(g.net.gen).toBe(2);
    g.pose(1, 200);
    expect(g.net.gen).toBe(2);
    g.deliver({ t: 'tlife', g: 2, op: 'dead', p: [0, 0, 0], yaw: 0, hp: 0, max: 6500 });
    expect(g.puppet.shown).toBe(false);
    expect(g.ctx.hud.feed).toHaveBeenLastCalledWith('TIAMAT CHASSIS DISABLED — REDEPLOY AT BADLANDS TERMINAL', '#ff4426');
    g.pose(2, 300);
    expect(g.puppet.shown).toBe(false);
  });

  it('holds a car cue until the wreck it names has arrived, for a moment', () => {
    const wrecks = new Map<number, unknown>();
    const g = guestSide(wrecks);
    g.deliver({ t: 'tlife', g: 1, op: 'dep', p: [0, 0, 0], yaw: 0, hp: 1, max: 6500 });
    g.w.router.dispatch({ t: 'tcue', g: 1, k: 'carry', wid: 9, hh: 0.95 } as never, 'host', false, 1000);
    expect(g.puppet.carry).not.toHaveBeenCalled();
    const wreck = { root: { quaternion: new THREE.Quaternion() }, setCarriedPose: vi.fn() };
    wrecks.set(9, wreck);
    g.net.update(1200);
    expect(g.puppet.carry).toHaveBeenCalledWith(wreck, 0.95);
    g.deliver({ t: 'tcue', g: 1, k: 'launch', wid: 9, v: [0, 10, 20], p: [0, 3, 0] });
    expect(g.puppet.release).toHaveBeenCalledWith(wreck, new THREE.Vector3(0, 10, 20), true);
    g.deliver({ t: 'tcue', g: 1, k: 'orb', i: 2, p: [0, 2, 0], v: [0, 0, 54], c: 1 });
    expect(g.puppet.orb).toHaveBeenCalledWith(2, new THREE.Vector3(0, 2, 0), new THREE.Vector3(0, 0, 54), true);
  });

  it('sends its own shots and [E] TALK to the host under the deploy it sees', () => {
    const g = guestSide();
    g.deliver({ t: 'tlife', g: 4, op: 'dep', p: [0, 0, 0], yaw: 0, hp: 1, max: 6500 });
    (g.puppet.radio.talk.ask as (o: boolean) => void)(false);
    (g.puppet.onShot as (...a: unknown[]) => void)(new THREE.Vector3(1, 2, 3), new THREE.Vector3(0, 0, -1), 80, 25, 'smg');
    (g.puppet.onBlast as (...a: unknown[]) => void)(new THREE.Vector3(1, 2, 3), 6, 300, 'player_rocket');
    expect(g.sent.map(s => s.event.t)).toEqual(['ttalk', 'tshot', 'tshot']);
    expect(of(g.sent, 'tshot')[0]!.event).toMatchObject({ g: 4, n: 1, o: [1, 2, 3], d: [0, 0, -1], a: 25, s: 'smg' });
    expect(of(g.sent, 'tshot')[1]!.event).toMatchObject({ n: 2, r: 6 });
  });
});

describe('blending two poses', () => {
  it('blends what is continuous, keeps what is discrete from the earlier, wraps angles the short way', () => {
    const a = createPoseState(), b = createPoseState(), out = createPoseState();
    a.units[0] = 0; b.units[0] = 1;
    a.angles[0] = 3.1; b.angles[0] = -3.1;
    a.claw = b.claw = 5; a.clawPhase = 0.2; b.clawPhase = 0.6;
    a.action = 1; b.action = 2; a.actionClock = 3; b.actionClock = 0;
    a.flags = b.flags = POSE_FLAG.aim; a.aim.set(0, 0, 0); b.aim.set(10, 0, 0);
    blendPose(a, b, 0.5, out);
    expect(out.units[0]).toBeCloseTo(0.5);
    expect(Math.abs(out.angles[0]!)).toBeGreaterThan(3.1);
    expect(out.clawPhase).toBeCloseTo(0.4);
    expect(out.action).toBe(1);
    expect(out.actionClock).toBe(3);
    expect(out.aim.x).toBeCloseTo(5);
    b.claw = 6;
    blendPose(a, b, 0.5, out);
    expect(out.clawPhase).toBeCloseTo(0.2);
  });
});
