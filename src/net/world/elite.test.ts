/**
 * Elite Troops on other screens (elite.ts): what the host says of a man and only when it changes, what a guest makes of it
 * and refuses, and what a guest's own flash and frags do on the host. Over the mocked transport (testkit.ts).
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Enemy } from '../../enemies/Enemy';
import type { Soldier } from '../../enemies/outpost/soldier';
import { applyGear, freshMove, GEAR, MOVE_KINDS, POSES, readGear, readMove, readPose, type PoseView } from '../../enemies/outpost/elite/coop';
import { freshAdvisor } from '../../enemies/outpost/elite/advisors';
import { KICK } from '../../enemies/outpost/elite/adv/numbers';
import { guestShots } from '../../enemies/outpost/elite/coopPuppet';
import type { EliteSoldier } from '../../enemies/outpost/elite/module';
import { FLASH } from '../../weapons/mattock';
import { Projectiles } from '../../weapons/Projectiles';
import { party } from './testkit';
import type { EliteEvent, EliteNet } from './elite';

vi.mock('../../enemies/outpost/elite/survivalKit', () => ({
  wear: vi.fn(() => true), visorMesh: vi.fn(() => null), hideVisor: vi.fn(), wearPack: vi.fn(), holdNozzle: vi.fn(), stowNozzle: vi.fn(), strip: vi.fn(),
}));
vi.mock('../../enemies/outpost/elite/dress', async original => ({ ...(await original<object>()), reloadElite: vi.fn(() => true) }));

/** A body that remembers what it was told to do. */
function man(uid: number, id = 'elite_trooper'): Enemy {
  const e = new Enemy();
  e.uid = uid;
  e.id = id as Enemy['id'];
  e.alive = true;
  e.health = e.maxHealth = 372;
  e.center.set(0, 1.1, 0);
  const anim = { scriptPosture: vi.fn(), setPosture: vi.fn(), play: vi.fn(), cancelReload: vi.fn(), rearm: vi.fn() };
  e.char = { root: new THREE.Group(), anim, bones: [], severed: new Set(), rig: { height: 1.85, bones: [] } } as unknown as Enemy['char'];
  e.eliteBody = { id: id as never, rig: { spinner: null, wings: null }, scripted: false, stunt: null, stuntAt: 0, holdAim: false } as unknown as Enemy['eliteBody'];
  return e;
}

type Job = 'none' | 'roll' | 'spray' | 'drag' | 'warn' | 'screen' | 'kit';

function soldier(e: Enemy, job: Job = 'none', jobAt = 0): EliteSoldier {
  return {
    e, reloadUntil: 0, surrendered: false, downed: false,
    elite: { id: e.id, survival: { job, jobAt, phase: 0, other: null, medic: false, charges: -1 }, advisor: freshAdvisor() },
  } as unknown as EliteSoldier;
}

/** A host whose Outpost has these Elites, a guest with a copy of each. */
function match(...soldiers: EliteSoldier[]) {
  const t = party(1, [undefined, { combat: { dropGrenade: vi.fn(() => true), fireRay: vi.fn() }, gore: { giveBack: vi.fn() } }], 'outpost');
  const elite = { w: { now: 10 }, soldiers, modules: [], playerDown: vi.fn() };
  (t.host.manager as unknown as { outpost: unknown }).outpost = { elite, get soldiers() { return elite.soldiers; } };
  const guest = t.gws[0]!;
  const copies = soldiers.map(s => {
    const copy = man(s.e.uid, s.e.id);
    (guest as unknown as { enemies: { map: Map<number, unknown> } }).enemies.map.set(copy.uid, { enemy: copy, to: { flags: 0, posture: 'stand', target: 0 } });
    return copy;
  });
  const said = <T extends EliteEvent['t']>(type: T): Extract<EliteEvent, { t: T }>[] => t.relay.sent(type) as Extract<EliteEvent, { t: T }>[];
  const net = (side: typeof t.hw): EliteNet => side.elite;
  // The gear is looked at five times a second: past the first look by now.
  const settle = (): void => { vi.advanceTimersByTime(250); t.step(); };
  return { ...t, elite, guest, copies, said, hostNet: net(t.hw), guestNet: net(guest), settle };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
  guestShots.reset();
  vi.clearAllMocks();
});

describe('what the host reads off a man', () => {
  it('names the survival motion he is in, how far into it, and who it is about', () => {
    const other = soldier(man(9));
    const s = soldier(man(7), 'roll', 8.5);
    const view: PoseView = { p: 'none', t: 0, other: 0 };
    expect(readPose(s as unknown as Soldier, null, 10, view)).toBe(true);
    expect(view).toEqual({ p: 'roll', t: 1.5, other: 0 });
    // The carrier walks up first; the nozzle is out from the second step.
    s.elite.survival.job = 'spray';
    s.elite.survival.other = other as unknown as Soldier;
    expect(readPose(s as unknown as Soldier, null, 10, view)).toBe(false);
    s.elite.survival.phase = 1;
    expect(readPose(s as unknown as Soldier, null, 10, view)).toBe(true);
    expect(view).toEqual({ p: 'spray', t: 1.5, other: 9 });
    s.elite.survival.job = 'none';
    expect(readPose(s as unknown as Soldier, null, 10, view)).toBe(false);
  });

  it('reads the bolt-on visor off his plates while it holds, and a taken medic pack but not the Corpsman\'s own', () => {
    const s = soldier(man(7));
    expect(readGear(s)).toBe(0);
    s.e.plates.push({ spec: { over: true } as never, hp: 55, mesh: new THREE.Mesh(), worn: false });
    expect(readGear(s)).toBe(GEAR.visor);
    s.e.plates[0]!.hp = 0;
    expect(readGear(s)).toBe(0);
    s.elite.survival.medic = true;
    expect(readGear(s)).toBe(GEAR.pack);
    const warden = soldier(man(8, 'elite_warden'));
    warden.elite.survival.medic = true;
    expect(readGear(warden)).toBe(0);
  });

  it('puts the shutters\' small share of a flash on a guest\'s copy, so the guest\'s own shell dazes him as little', () => {
    const e = man(7);
    applyGear({} as never, e, GEAR.flashVisor);
    expect(e.flashScale).toBeLessThan(0.2);
    applyGear({} as never, e, 0);
    expect(e.flashScale).toBe(1);
  });
});

describe('motions on the wire', () => {
  it('is said once, held while it runs, and ended when it is over', () => {
    const s = soldier(man(7), 'roll', 10);
    const t = match(s);
    t.step();
    expect(t.said('epose')).toHaveLength(1);
    expect(t.said('epose')[0]).toMatchObject({ uid: 7, p: POSES.indexOf('roll') });
    expect(t.guestNet.puppets.current(7)).toBe('roll');
    // The guest's copy takes the pose as it is posed.
    expect(t.guestNet.posture(t.copies[0]!)).toBe(true);
    expect(t.copies[0]!.eliteBody!.stunt).toBeTypeOf('function');
    t.elite.w.now = 10.6;
    t.step();
    expect(t.said('epose')).toHaveLength(1);
    s.elite.survival.job = 'none';
    t.step();
    expect(t.said('epose').at(-1)).toMatchObject({ uid: 7, p: 0 });
    expect(t.guestNet.puppets.current(7)).toBe('none');
    expect(t.copies[0]!.eliteBody!.stunt).toBeNull();
    expect(t.guestNet.posture(t.copies[0]!)).toBe(false);
    t.dispose();
  });

  it('is told to a player who comes back in the middle of it', () => {
    const t = match(soldier(man(7), 'screen', 8));
    t.step();
    const before = t.said('epose').length;
    t.hostNet.catchUp(t.guestLobbies[0]!.you);
    t.relay.flush();
    const again = t.said('epose').slice(before);
    expect(again).toHaveLength(1);
    expect(again[0]).toMatchObject({ uid: 7, p: POSES.indexOf('screen') });
    expect(again[0]!.s).toBeCloseTo(2, 1);
    t.dispose();
  });

  it('drops junk', () => {
    const t = match(soldier(man(7)));
    const send = (event: unknown): void => (t.hw as unknown as { w: { send(e: unknown): void } }).w.send(event);
    for (const bad of [
      { t: 'epose', uid: 'seven', p: 1, s: 0, ht: 0 }, { t: 'epose', uid: 7, p: 99, s: 0, ht: 0 }, { t: 'epose', uid: 7, p: 1, s: Infinity, ht: 0 },
      { t: 'egear', list: 'all' }, { t: 'egear', list: [[7, -1]] }, { t: 'erel', uid: 7, s: 900 }, { t: 'edes', uid: 7, o: 7, k: 'nuke' },
      { t: 'efrag', slot: 9, tag: 1 }, { t: 'efrag', slot: 0, tag: 1e9 },
    ]) send(bad);
    t.relay.flush();
    expect(t.guestNet.puppets.size).toBe(0);
    expect(t.guestNet.counts).toEqual({});
    t.dispose();
  });
});

describe('reloads and gear on the wire', () => {
  it('says a reload as it starts and when it is called off, and nothing when it runs out', () => {
    const s = soldier(man(7));
    const t = match(s);
    t.step();
    s.reloadUntil = 12.6;
    t.step();
    t.step();
    expect(t.said('erel')).toEqual([{ t: 'erel', uid: 7, s: 2.6 }]);
    // Called off half way.
    s.reloadUntil = 0;
    t.step();
    expect(t.said('erel').at(-1)).toEqual({ t: 'erel', uid: 7, s: 0 });
    // One that runs to its end.
    s.reloadUntil = 13;
    t.step();
    t.elite.w.now = 13.5;
    s.reloadUntil = 0;
    t.step();
    expect(t.said('erel')).toHaveLength(3);
    t.dispose();
  });

  it('tells each guest a man\'s gear once, and again when it changes', () => {
    const s = soldier(man(7));
    const t = match(s);
    t.settle();
    expect(t.said('egear')).toHaveLength(0);
    s.elite.survival.medic = true;
    t.settle();
    t.settle();
    expect(t.said('egear')).toEqual([{ t: 'egear', list: [[7, GEAR.pack]] }]);
    s.elite.survival.medic = false;
    t.settle();
    expect(t.said('egear').at(-1)).toEqual({ t: 'egear', list: [[7, 0]] });
    t.dispose();
  });
});

describe('the Advisors on the wire', () => {
  const advisor = (uid: number): EliteSoldier => soldier(man(uid, 'elite_advisor'));

  it('reads the move he is in, with what a copy needs to play it', () => {
    const s = advisor(7);
    const view = freshMove();
    expect(readMove(s, view)).toBe(false);
    const m = s.elite.advisor.move;
    m.kind = 'vault';
    m.t = 0.2;
    m.anchors.hand.set(1, 1.1, 2);
    s.elite.advisor.vault.height = 0.9;
    expect(readMove(s, view)).toBe(true);
    expect(view).toMatchObject({ k: 'vault', t: 0.2, lift: 0.9, hit: false, whiff: false });
    expect(view.hand.toArray()).toEqual([1, 1.1, 2]);
    m.kind = 'kick';
    m.end = KICK.end + KICK.whiffExtra;
    expect(readMove(s, view) && view.whiff).toBe(true);
    m.done = true;
    expect(readMove(s, view) && view.hit && !view.whiff).toBe(true);
  });

  it('names his swagger, stalk and patching between moves, and none of them during one', () => {
    const s = advisor(7);
    const view: PoseView = { p: 'none', t: 0, other: 0 };
    s.elite.advisor.swaggering = true;
    expect(readPose(s as unknown as Soldier, null, 10, view) && view.p).toBe('swagger');
    s.elite.advisor.move.kind = 'dive';
    expect(readPose(s as unknown as Soldier, null, 10, view)).toBe(false);
    s.elite.advisor.move.kind = null;
    s.elite.advisor.swaggering = false;
    s.elite.advisor.crouched = true;
    expect(readPose(s as unknown as Soldier, null, 10, view) && view.p).toBe('stalk');
    s.elite.advisor.patched = true;
    expect(readPose(s as unknown as Soldier, null, 10, view) && view.p).toBe('patient');
  });

  it('says a swagger once however long it lasts, and a guest\'s copy does not start it over', () => {
    const s = advisor(7);
    const t = match(s);
    s.elite.advisor.swaggering = true;
    for (let i = 0; i < 8; i++) {
      t.elite.w.now = 10 + i;
      t.step();
      t.guestNet.animate(1);
    }
    expect(t.said('epose')).toHaveLength(1);
    expect(t.guestNet.puppets.seen.swagger).toBe(1);
    // A player coming back is told of it, and the one already playing carries on.
    t.hostNet.catchUp(t.guestLobbies[0]!.you);
    t.relay.flush();
    expect(t.guestNet.puppets.seen.swagger).toBe(1);
    // Past the age at which a motion nobody ended is given up: a held one is not.
    for (let i = 0; i < 40; i++) t.guestNet.animate(1);
    expect(t.guestNet.puppets.current(7)).toBe('swagger');
    t.dispose();
  });

  it('says a move once, then that it landed, then that it is over', () => {
    const s = advisor(7);
    const t = match(s);
    const m = s.elite.advisor.move;
    m.kind = 'kick';
    m.t = 0.1;
    m.end = KICK.end;
    t.step();
    t.elite.w.now = 10.4;
    m.t = 0.5;
    t.step();
    expect(t.said('emove')).toHaveLength(1);
    expect(t.said('emove')[0]).toMatchObject({ uid: 7, k: MOVE_KINDS.indexOf('kick') });
    expect(t.guestNet.moves.current(7)).toBe('kick');
    m.done = true;
    t.step();
    expect(t.said('emove').at(-1)).toMatchObject({ uid: 7, x: 1 });
    expect(t.guestNet.moves.seen.kickHit).toBe(1);
    m.kind = null;
    t.step();
    expect(t.said('emove').at(-1)).toMatchObject({ uid: 7, k: 0 });
    expect(t.guestNet.moves.current(7)).toBe('none');
    t.dispose();
  });

  it('drops a move for a man who is no Advisor, or with a bad number', () => {
    const t = match(soldier(man(7)), advisor(8));
    const send = (event: unknown): void => (t.hw as unknown as { w: { send(e: unknown): void } }).w.send(event);
    send({ t: 'emove', uid: 7, k: 1, s: 0, ht: 0 });
    send({ t: 'emove', uid: 8, k: 99, s: 0, ht: 0 });
    send({ t: 'emove', uid: 8, k: 3, s: 0, ht: 0, h: [1, 'a', 2] });
    send({ t: 'emove', uid: 8, k: 4, s: 0, ht: 0, f: 99 });
    t.relay.flush();
    expect(t.guestNet.moves.current(7)).toBe('none');
    expect(t.guestNet.moves.current(8)).toBe('none');
    t.dispose();
  });

  it('puts the wiped team\'s banner on a guest', () => {
    const t = match();
    t.host.events.emit('elite:teamWiped', { team: 'advisors', squad: 'Hotel' });
    t.relay.flush();
    t.guestNet.animate(0.5);
    expect(t.guests[0]!.ctx.hud.banner).toHaveBeenCalledWith('ADVISOR TEAM ELIMINATED', 'EVERY TRANSPONDER IS DARK', '#ff2a2a');
    t.dispose();
  });
});

describe('the deserter\'s verdict', () => {
  it('keeps a guest\'s copy from firing at a man who turned back', () => {
    const t = match(soldier(man(7)), soldier(man(8)));
    t.host.events.emit('elite:deserter', { enemy: { uid: 7 } as never, target: { uid: 8 } as never, what: 'warn' });
    t.relay.flush();
    const shooter = t.copies[0]!;
    expect(guestShots.target(shooter, new THREE.Vector3())).toBe(true);
    expect(guestShots.execute(shooter, null)).toBe(true);
    t.host.events.emit('elite:deserter', { enemy: { uid: 7 } as never, target: { uid: 8 } as never, what: 'comply' });
    t.relay.flush();
    expect(guestShots.execute(shooter, null)).toBe(false);
    expect((t.copies[1]!.char.anim as unknown as { rearm: ReturnType<typeof vi.fn> }).rearm).toHaveBeenCalled();
    t.dispose();
  });
});

describe('a guest\'s flash shell', () => {
  function flashes(t: ReturnType<typeof match>): { radius: number }[] {
    const seen: { radius: number }[] = [];
    t.host.events.on('weapon:flash', f => seen.push({ radius: f.radius }));
    return seen;
  }

  it('counts on the host, with the shell\'s own radius whatever the guest says, a few a second at most', () => {
    const t = match();
    const seen = flashes(t);
    const body = t.bodies[0]!.position;
    for (let i = 0; i < 9; i++) t.sendFrom(0, { t: 'eflash', at: [body.x, 1, body.z - 3], radius: 500 });
    t.relay.flush();
    expect(seen).toHaveLength(4);
    expect(seen[0]!.radius).toBe(FLASH.radius);
    t.dispose();
  });

  it('is refused from far beyond the shell\'s reach, or with no place', () => {
    const t = match();
    const seen = flashes(t);
    t.sendFrom(0, { t: 'eflash', at: [900, 0, 0] });
    t.sendFrom(0, { t: 'eflash', at: ['a', 0, 0] });
    t.relay.flush();
    expect(seen).toHaveLength(0);
    t.dispose();
  });

  it('is sent by the guest\'s own burst', () => {
    const t = match();
    const seen = flashes(t);
    const body = t.bodies[0]!.position;
    t.guests[0]!.events.emit('weapon:flash', { position: new THREE.Vector3(body.x, 1, body.z - 2), radius: 6 });
    t.relay.flush();
    expect(seen).toHaveLength(1);
    t.dispose();
  });

  it('pays the guest who stops an execution with it, not the host', () => {
    const t = match();
    t.host.events.on('weapon:flash', () => { expect(t.hw.rewardActing(150, 'INTERVENED', new THREE.Vector3(1, 1, 1))).toBe(true); });
    const body = t.bodies[0]!.position;
    t.sendFrom(0, { t: 'eflash', at: [body.x, 1, body.z] });
    t.relay.flush();
    expect(t.relay.sent('award')).toHaveLength(1);
    // The host's own doing is the host's to pay.
    expect(t.hw.rewardActing(150, 'INTERVENED', new THREE.Vector3())).toBe(false);
    t.dispose();
  });
});

describe('a friend put down', () => {
  it('is remarked on once, not every look', () => {
    const t = match(soldier(man(7)));
    const life = t.hw.team.life(t.guestLobbies[0]!.you);
    t.settle();
    life.state = 'down';
    t.settle();
    t.settle();
    expect(t.elite.playerDown).toHaveBeenCalledTimes(1);
    t.dispose();
  });
});

describe('a frag an Elite picks up', () => {
  it('is taken out of the thrower\'s hands: their own on their screen, a copy on the others', () => {
    const t = match();
    const seat = 2;
    for (const remote of t.remotes.values()) (remote as unknown as { seat: number }).seat = seat;
    const dropped = (t.guests[0]!.ctx.combat as unknown as { dropGrenade: ReturnType<typeof vi.fn> }).dropGrenade;
    // The guest's frag, as the host's copy of it is numbered.
    t.hw.grenadeTaken((seat << 16) | 5, true);
    t.relay.flush();
    expect(t.said('efrag')).toEqual([{ t: 'efrag', slot: t.guestLobbies[0]!.me!.slot, tag: 5 }]);
    expect(dropped).toHaveBeenCalledWith(5, true);
    t.dispose();
  });

  it('is found on a host among friends\' copies, and never a friend\'s copy anywhere else', () => {
    const frag = (cosmetic: boolean, tag: number) => ({
      live: true, kind: 'grenade', team: 'player', source: 'grenade', fuse: 2, cosmetic, tag, position: new THREE.Vector3(), velocity: new THREE.Vector3(),
    });
    const out = [0, 0, 0].map(() => ({ position: new THREE.Vector3(), fuse: 0, speed: 0 }));
    const count = (hosting: boolean, ...live: unknown[]): number => {
      const projectiles = Object.assign(Object.create(Projectiles.prototype) as object, { live, ctx: { coop: { hosting } } }) as unknown as Projectiles;
      return projectiles.listPlayerGrenades(out);
    };
    expect(count(true, frag(false, 1), frag(true, (1 << 16) | 3))).toBe(2);
    // A friend's copy has a moment less on it than it shows.
    expect(out[1]!.fuse).toBeCloseTo(1.8);
    expect(count(false, frag(true, (1 << 16) | 3))).toBe(0);
    expect(count(true, frag(true, 0))).toBe(0);
  });
});
