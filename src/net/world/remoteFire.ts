/**
 * A player's weapons on the other screens. A gun's actions go out as small events and are drawn there by
 * the shooter's own FX code from the friend's body (weapons/watch.ts, the remote FX table):
 *
 * - `fire`: one pull. The weapon, the eye and the way the round went, and (when it is not one plain round) its kind, which
 *   hand and barrel, how many rounds and the seed their spread was drawn from. It is for the eye and the ear only: what a
 *   shot hit is a claim with its own shot id (claims.ts). The host lets a guest's through when it left their body and is
 *   not a flood (authority.ts `acceptFire`).
 * - `round`: a projectile left the gun (a rocket, a shell, a grenade, a stake, a plasma ball): every screen flies its own copy.
 * - `loop`: something that lasts ended: the Lance's beam, its giant ball (where it went off), the Kiln's stream, the Bellows'
 *   carry (kind `hose`). Each begins with a `fire` of that kind, and its aim between is the friend's pose, which already
 *   crosses 20 times a second.
 * - `held`: the gun in hand and the mods fitted to it, sent when either changes, so a suppressed shot sounds suppressed there.
 * - `mfx`: something a melee swing drew in the air (a slash, a ring, dash streaks, a slam), drawn there in the same place.
 *   Kind `kick` is a kick's boot (kicks-and-parkour 3.10): where from, which way, the impulse, the reach and the move, so
 *   each screen punts its own dead bodies with the same numbers and hears the kick from the kicker.
 * - `reload`: a reload starts, with the variant and duration the shooter is playing.
 *
 * A stim, the rocket's laser up and a Lance charge ride in the player's pose as bits (`doing`, pose.ts DOING).
 *
 * A guest's go to the host, who checks them, draws them and passes them to the other guests with the sender's slot stamped.
 * Nothing drawn from these hurts anything. Gun Kata's notice is here too: it opens the host's fire-rate check for the burst.
 */
import * as THREE from 'three';
import type { ChargeKind, ExplosionSpec, FireKind, FireNote, MeleeFx, ProjectileSpec, ProjectileTrail, WeaponId } from '../../core/gameplay';
import type { TracerKind } from '../../core/contracts';
import { SeededRandom, randomInCone, randomInConeExact } from '../../core/math';
import { TUNING, WEAPONS } from '../../weapons/data';
import { CHARGES, CHARGE_KINDS, special } from '../../weapons/chargeData';
import { THROWBACK } from '../../weapons/throwback';
import { LANCE_LOOK } from '../../weapons/lance';
import { LANCE_BALL_WIRE } from '../../weapons/lanceMods';
import { QUIVER_WIRE, ROCKET_LASER } from '../../weapons/laser';
import type { Combat } from '../../weapons/Combat';
import { carrierLinks } from '../../weapons/hold';
import { validHullKey } from './driveBodies';
import { emptyRound, isEnemyTarget, quiverSpecial, type QuiverRound } from '../../weapons/quiverMods';
import { decodeQuiverWire, encodeQuiverWire } from '../../weapons/quiverRounds';
import { SPOT_ENEMY, SPOT_VEHICLE, spotterMarkUid } from '../../weapons/quiverSpotter';
import { STIM } from '../../progression/data';
import { KICK_RULES } from '../../weapons/melee/kickData';
import { DOING, equippedMods, validMods } from '../pose';
import { attackEye } from './attackEye';
import type { RemotePlayer } from '../remote';
import type { WorldContext, WorldModule } from './context';
import type { Late } from './late';
import { validVec, type Vec } from './wire';

/** The most rounds one shot told by a teammate may hold (`FireEvent.n`): 140 Mattock darts tripled is 420. */
export const MAX_RAYS = 512;

/**
 * `slot` is stamped by the host. `k`: what the shot is when not the gun's ordinary round (FireKind). `f`: bit 1 the left
 * hand's gun, bit 2 the gun's second kind of round, the rest the barrel. `n`: hitscan rounds (unset: one; 0: none, the round
 * flies as a `proj`). `c` and `s`: the half-angle of their cone and the seed their spread was drawn from, for more than one.
 * The SPRIG's full-auto round sends `c` alone: its direction is already drawn, the cone only says it was full auto.
 */
export type FireEvent = {
  t: 'fire'; weapon: string; origin: Vec; dir: Vec; slot?: number;
  k?: FireKind; f?: number; n?: number; c?: number; s?: number;
  /** The tracer a perk of the shooter's gives the round: 1 + its index in `PERK_TRACERS`. Unset: the gun's own. */
  tc?: number;
  /** A melee swing: its sound and pitch. Its `f`: bit 1 a heavy swing, bit 2 the energy blade. */
  snd?: string; p?: number;
  /** Authored move and actual playback duration (seconds), when known. */
  move?: string; duration?: number;
  /**
   * The Bellows carrying something (`k` 'grab', a few a second while it does): `u` the living enemy it carries (unset: something
   * dead, on the aim), `d` metres from the eye it is held at. Its shockwave is `k` 'punt', with bit 2 of `f` for a throw.
   */
  u?: number; d?: number;
};
/** Something a swing drew in the air (core/gameplay.ts MeleeFx), as its vectors and numbers. */
export type MeleeFxEvent = { t: 'mfx'; k: MeleeFx['kind']; a: Vec; b?: Vec; c?: Vec; x?: number; y?: number; l?: string; u?: number; slot?: number };
/**
 * Something that lasts ended (`weapon:loop`). `at` and `n`: where a giant ball went off, and the wall's normal there. `proj`:
 * the sender's own projectile `i` went off at `at` (or, a stake, stopped in a body there), so its copies end there. `whine`:
 * the rotary cannon's barrels began to turn (`on`) or ran down. `stick`: the sender's own planted charge `i` (a satchel
 * charge, a sticky bomb) took hold: at `at` facing `n` in the world, or, with `e` and `b`, on bone `b` of enemy `e`, `at`
 * and `n` then being in that bone's own space. With `v`, the offset and facing are local to the shared vehicle. `spot`: the
 * sender's Quiver Spotter painted enemy `e`, or with `vk` the vehicle (anything `vehicles.paintable` lists) of that uid.
 */
export type LoopEvent = {
  t: 'loop'; k: 'beam' | 'giant' | 'hose' | 'spin' | 'whine' | 'proj' | 'stick' | 'spot' | 'pop' | 'ring'; slot?: number; at?: Vec; n?: Vec; i?: number; on?: 1;
  e?: number; b?: number; v?: number; vk?: 1;
};
/**
 * A projectile left a player's gun: every other screen flies its own copy, which hurts nothing. `k` its kind, `src` the
 * weapon (or `grenade`), `o` and `v` where it starts and how fast, `i` its number if it explodes (a `loop` of kind `proj` ends
 * its copies). The rest only when set: `g` gravity, `l` seconds to live,
 * `fu` fuse, `tr` trail, `sz` size, `tc` tracer tint, `x` it explodes, `w` it steers for the laser, `fk` a flak shell, `st` a sticky charge, `tg` the
 * enemy a missile is after (`tk` set: the uid is a vehicle's, from `vehicles.paintable`, since the two count separately), `q`
 * its turn rate, steer delay, weave, acceleration and top speed, `hx` a helix salvo's six numbers, `qv` a modded Quiver round's
 * eight numbers.
 */
export type ProjEvent = {
  t: 'round'; slot?: number; k: string; src: string; o: Vec; v: Vec; i?: number;
  g?: number; l?: number; fu?: number; tr?: string; sz?: number; tc?: string; x?: 1; w?: 1; fk?: 1; st?: 1; wp?: 1; tb?: 1; cl?: 1; lm?: 1 | 2;
  td?: 1; bk?: 1; tw?: 1; sg?: 1;
  /** Which of the satchel's charges it is: 1 + its place in `CHARGE_KINDS` (weapons/chargeData.ts). Unset: the plain one. */
  ch?: number;
  ab?: number; tg?: number; tk?: 1; q?: number[]; hx?: number[]; qv?: number[];
};
/** The gun a player holds and the mods fitted to it. */
export type KitEvent = { t: 'held'; weapon: string; mods: string[]; slot?: number };
/** Reload start: duration in seconds, empty (1) or tactical (0), and shell count or attached launcher when used. */
export type ReloadEvent = { t: 'reload'; weapon: WeaponId; d: number; e: 0 | 1; n?: number; l?: 1; slot?: number };
type SideEvent = LoopEvent | ProjEvent | MeleeFxEvent | ReloadEvent;
type WeaponEvent = FireEvent | KitEvent | SideEvent;
/** Guest to host: my Gun Kata brain chip went. Its burst outruns the gun's rate for `KATA.window` s (authority.ts `kata`). */
export type KataEvent = { t: 'kata' };

const PROJECTILES: readonly ProjectileSpec['kind'][] = ['rocket', 'shell', 'grenade', 'bullet', 'plasma', 'stake'];
const TRAILS: readonly ProjectileTrail[] = ['none', 'smoke', 'big', 'hellfire', 'rings', 'howitzer', 'sparks', 'swarm', 'plasma', 'missile'];
/**
 * What a guest may send in a second, by kind, each with its own count (they shared one of 40 once: a fast explosive gun's
 * launches and landings together ran it out, and copies went untold where they ended). `end` is a round's landing: one for
 * each launch and more, so the word that ends a copy is the last thing ever dropped.
 */
const PER_SECOND = { round: 80, end: 240, loop: 30, mfx: 60, reload: 10 } as const;
/** The tracers a perk gives a gun's rounds (progression/data.ts TRACER_ORDER), and the Trommel's burning fifth round, by number on the wire. Add at the end only. */
export const PERK_TRACERS: readonly TracerKind[] = ['hellfire', 'bloodthirst', 'berserk', 'trommelTracer'];
/**
 * A pose and a shot travel on separate lanes, and a dash covers 26 m a second.
 * The same allowance the host gives a hit claim (authority.ts).
 */
export const originSlack = (pingMs: number | undefined): number => 7 + 26 * (0.35 + Math.min(1500, pingMs ?? 250) / 1000);
/** Milliseconds between the `fire` events of a held Kiln. */
const HOSE_MS = 120;
/** Seconds between looks at what the local player holds, for `held`. */
const KIT_EVERY = 0.4;
/** Millimetres for a position, a ten-thousandth for a direction: what a tracer needs, in a third of the bytes. */
const mm = (n: number): number => Math.round(n * 1000) / 1000;
const unit = (n: number): number => Math.round(n * 10000) / 10000;
const point = (v: THREE.Vector3): Vec => [mm(v.x), mm(v.y), mm(v.z)];
const finite = (n: unknown, lo: number, hi: number): n is number => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
const SWING_MOVES: readonly string[] = [
  'light1', 'light2', 'light3', 'heavy', 'stab', 'stab1', 'stab2', 'stab3', 'cleave', 'spin', 'wave', 'flurry',
  'heavyUp', 'heavyOverhead', 'heavyLeft', 'heavyRight', 'heavyThrust',
] satisfies import('../../core/gameplay').SwordMove[];
const swingMove = (move: unknown): move is string => typeof move === 'string' && SWING_MOVES.includes(move);
const swingDuration = (seconds: unknown): seconds is number => finite(seconds, 0.01, 5);

/** Allocation-free byte estimate for the FX stats counter (replaces hot-path JSON.stringify on every shot). */
function wireEstimate(event: WeaponEvent): number {
  switch (event.t) {
    case 'fire': return 76 + (event.k ? 12 : 0) + (event.n ? 8 : 0) + (event.snd ? 16 : 0) + (event.move ? event.move.length + 4 : 0) + (event.duration ? 12 : 0);
    case 'round': return 96 + (event.q ? 36 : 0) + (event.tk ? 6 : 0) + (event.hx ? 24 : 0) + (event.qv ? 32 : 0);
    case 'loop': return 44 + (event.at ? 24 : 0) + (event.n ? 24 : 0) + (event.vk ? 6 : 0);
    case 'mfx': return 92;
    case 'reload': return 52;
    case 'held': return 28 + (event.mods?.length ?? 0) * 4;
  }
}

export class RemoteFire implements WorldModule {
  /** Events sent and drawn, by kind, since the world began: for the proofs and the bandwidth numbers. */
  readonly sent = { fire: 0, round: 0, loop: 0, held: 0, mfx: 0, reload: 0, bytes: 0 };
  readonly drawn = { fire: 0, round: 0, loop: 0, held: 0, mfx: 0, reload: 0 };

  private readonly rng = new SeededRandom();
  private readonly dir = new THREE.Vector3();
  private readonly origin = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly vehicleBlast: ExplosionSpec = { kind: 'barrel', radius: 0, damage: 0, team: 'player', source: '' };
  private readonly note: FireNote = {
    kind: 'gun', left: false, barrel: 0, rays: 0, cone: 0, seed: 0, alt: false, aimed: false, to: new THREE.Vector3(),
    swing: { sound: '', pitch: 1, heavy: false, energy: false },
  };
  private readonly mfx: MeleeFx = { kind: 'slash', a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), x: 0, y: 0, look: '' };
  /** When the local player's stim injection is over on the others' screens. */
  private stimUntil = -Infinity;
  private readonly spec: ProjectileSpec = { origin: new THREE.Vector3(), velocity: new THREE.Vector3(), kind: 'rocket', team: 'player', damage: 0, source: '', cosmetic: true };
  /** Scratch for `vehicles.paintable`, so resolving a missile's vehicle target builds nothing. */
  private readonly hulls: import('../../core/gameplay').MissileTarget[] = [];
  private readonly quiverRound: QuiverRound = emptyRound();
  private hoseAt = -Infinity;
  private nextTag = 0;
  /** Cache the current kit so checking it on every shot only compares the weapon and fitted version. */
  private kitSent: KitEvent | null = null;
  private kitVersion: number | undefined;
  private kitIn = 0;
  /** Host: each player's latest kit, by lobby id, for a guest who arrives later. */
  private readonly kits = new Map<string, KitEvent>();
  /** Each friend's latest kit by slot, kept for a body that is built after the word came. */
  private readonly held = new Map<number, { kit: KitEvent; owner?: string }>();
  /** Host: side events each guest has sent this second, by kind (`PER_SECOND`). */
  private readonly side = new Map<string, { second: number } & Record<keyof typeof PER_SECOND, number>>();
  /** Host: side events left out because a guest sent more of a kind than `PER_SECOND` allows. */
  dropped = 0;

  /** `late` (host): keeps a guest's event for a moment when it arrives before that guest's body does. */
  constructor(private readonly w: WorldContext, private readonly late?: Late) {
    w.listen('weapon:switched', () => this.sendKit());
    w.listen('weapon:fired', event => this.shoot(event.weapon, event.origin, event.dir, event.note ?? null));
    w.listen('weapon:reload', event => {
      if (event.phase !== 'start' || !w.ready || !w.ctx.player.alive) return;
      this.sendKit();
      this.send({
        t: 'reload', weapon: event.weapon, d: unit(event.duration), e: event.fromEmpty ? 1 : 0,
        ...(event.shells ? { n: event.shells } : {}), ...(event.launcher ? { l: 1 } : {}),
      });
    });
    w.listen('weapon:loop', event => {
      if (event.kind === 'whine') this.send(event.on ? { t: 'loop', k: 'whine', on: 1 } : { t: 'loop', k: 'whine' });
      else if (!event.on) this.send({ t: 'loop', k: event.kind, ...(event.kind === 'giant' ? { at: point(event.at), ...(event.normal ? { n: point(event.normal) } : {}) } : {}) });
    });
    w.listen('melee:fx', e => this.send({
      t: 'mfx', k: e.kind, a: point(e.a),
      ...(e.kind === 'slam' || e.kind === 'sound' ? {} : e.kind === 'ricochet' ? { b: point(e.b) } : { b: [unit(e.b.x), unit(e.b.y), unit(e.b.z)] as Vec }),
      ...(e.kind === 'slash' ? { c: [unit(e.c.x), unit(e.c.y), unit(e.c.z)] as Vec } : e.kind === 'slam' ? { b: [unit(e.b.x), unit(e.b.y), unit(e.b.z)] as Vec } : {}),
      ...(e.x ? { x: mm(e.x) } : {}), ...(e.y ? { y: mm(e.y) } : {}), ...(e.kind === 'slash' || e.kind === 'sound' || e.kind === 'kick' || e.kind === 'deflect' ? { l: e.look } : {}),
      ...(e.kind === 'stab' && e.uid ? { u: Math.round(e.uid) } : {}),
    }));
    w.listen('stim:inject', () => { this.stimUntil = performance.now() + STIM.seconds * 1000; });
    // A guest's Gun Kata: the host lets its burst through the fire-rate check (authority.ts `kata`).
    if (!w.hosting) w.listen('chip:kata', () => w.send({ t: 'kata' }));
    w.router.host('fire', (value, from, now) => this.fireIn(value, from, now));
    w.router.guest('fire', value => this.draw(value));
    w.router.host('loop', (value, from, now) => this.sideIn(value, from, now));
    w.router.guest('loop', value => this.drawLoop(value));
    w.router.host('round', (value, from, now) => this.sideIn(value, from, now));
    w.router.guest('round', value => this.drawProjectile(value));
    w.router.host('mfx', (value, from, now) => this.sideIn(value, from, now));
    w.router.guest('mfx', value => this.drawMelee(value));
    w.router.host('reload', (value, from, now) => {
      if (validReload(value)) this.sideIn(value, from, now);
    });
    w.router.guest('reload', value => this.drawReload(value));
    w.router.host('held', (value, from, now) => this.kitIn_(value, from, now));
    w.router.guest('held', value => this.drawKit(value));
    w.router.host('kata', (_value, from, now) => { w.validator.kata(from, now); });
  }

  private send(event: WeaponEvent, to?: string): void {
    if (!this.w.ready) return;
    const slot = this.w.session.lobby.me?.slot;
    const out = this.w.hosting && event.slot === undefined ? { ...event, slot } : event;
    this.sent[event.t]++;
    this.sent.bytes += wireEstimate(out);
    this.w.send(out, to);
  }

  // -------------------------------------------------------------------------------------------
  // Sending
  // -------------------------------------------------------------------------------------------

  /** The local player fired: tell the others what, and how it looks. `note` unset: one plain round down the aim. */
  private shoot(weapon: WeaponId, origin: THREE.Vector3, dir: THREE.Vector3, note: FireNote | null): void {
    const { ctx } = this.w;
    if (!ctx.player.alive) return;
    // The Kiln fires thirty globs a second: the others are told a few times a second that it is still on (their copy of the
    // stream follows the friend's pose between).
    if (note?.kind === 'hose') {
      const now = performance.now();
      if (now - this.hoseAt < HOSE_MS) return;
      this.hoseAt = now;
    }
    const event: FireEvent = { t: 'fire', weapon, origin: point(origin), dir: [0, 0, 0] };
    let way = dir;
    if (note?.kind === 'swing') {
      event.k = 'swing';
      const told = note.swing;
      if (told) {
        const flags = (told.heavy ? 1 : 0) | (told.energy ? 2 : 0);
        if (flags) event.f = flags;
        event.snd = told.sound;
        if (swingMove(told.move)) event.move = told.move;
        if (swingDuration(told.duration)) event.duration = unit(told.duration);
        if (told.pitch !== 1) event.p = mm(told.pitch);
      }
    } else if (note) {
      if (note.kind !== 'gun') event.k = note.kind;
      const flags = (note.left ? 1 : 0) | (note.alt ? 2 : 0) | (note.barrel << 2);
      if (flags) event.f = flags;
      if (note.aimed) way = this.dir.subVectors(note.to, origin).normalize();
      else if (note.rays === 1 && note.cone > 0 && note.seed !== 0) {
        // One round off the aim (a rotary cannon's wobble): its own direction says it all, in no more bytes.
        // The SPRIG's full-auto round is drawn the way Weapons.ts drew it: exactly inside its cone.
        way = weapon === 'sprig'
          ? randomInConeExact(dir, note.cone, this.dir, this.rng.seed(note.seed))
          : randomInCone(dir, note.cone, this.dir, this.rng.seed(note.seed));
        // The SPRIG's Auto Sear: the cone too (no seed: the direction is already drawn), so the others know the round was full
        // auto's and show its flash and report (watch.ts). Only this gun has a cone on a single round it says so for.
        if (weapon === 'sprig') event.c = unit(note.cone);
      } else if (note.rays > 1 && note.cone > 0) {
        event.c = unit(note.cone);
        event.s = note.seed;
      } else if (note.seed !== 0) {
        // A round with no cone that still draws from a seed: the AUGER's fragments (weapons/augerFire.ts), the same on every screen.
        event.s = note.seed;
      }
      if (note.rays !== 1 && note.kind === 'gun') event.n = note.rays;
      if (note.kind === 'grab') {
        if (note.uid) event.u = note.uid;
        event.d = mm(note.dist ?? 0);
      }
    }
    event.dir = [unit(way.x), unit(way.y), unit(way.z)];
    // A perk's tracer (Hellfire, Bloodthirst, Berserk) is this player's to say: the others do not know their perks.
    if (note?.kind !== 'swing') {
      const perk = note?.tracer ?? (ctx.weapons as { modifiers?: { tracer?: TracerKind | null } }).modifiers?.tracer;
      const tracer = perk ? PERK_TRACERS.indexOf(perk) + 1 : 0;
      if (tracer > 0) event.tc = tracer;
    }
    // Kit and shot share the ordered action lane, including the host's relay to the other guests.
    this.sendKit();
    this.send(event);
  }

  /**
   * The local player's gun launched `spec` (Combat.spawnProjectile): every other screen flies a copy. Returns the number an
   * explosive round goes by between screens (0: none), which `landed` quotes when it goes off.
   */
  projectile(spec: ProjectileSpec): number {
    const deflected = spec.source === 'sword_ricochet' || spec.source === 'sword_deflect' || spec.source === 'sword_parry';
    const returnedFlash = spec.kind === 'grenade' && spec.source === THROWBACK.flashSource;
    if (spec.team !== 'player' || spec.cosmetic || spec.kind === 'flame' || !this.w.ready) return 0;
    if (!this.w.ctx.player.alive && !(this.w.hosting && (deflected || returnedFlash))) return 0;
    // A gun's round, a thrown grenade, or a katana-deflected explosive. A call-in's rounds are the call-in's to show (callins.ts).
    if (!deflected && !returnedFlash && spec.source !== 'grenade' && !Object.hasOwn(WEAPONS, spec.source)) return 0;
    const event: ProjEvent = { t: 'round', k: spec.kind, src: spec.source, o: point(spec.origin), v: point(spec.velocity) };
    let tag = 0;
    const qvSpecial = quiverSpecial(spec.quiver);
    // A round whose end the others must be told: one that goes off, a stake (which stops in a body or flies on through it by
    // what it did to that body on this screen), any modded Quiver round, and the rocket's tandem, bunker, tripwire and airburst.
    if (spec.explosion || spec.flak || spec.wp || spec.cluster || spec.kind === 'stake' || spec.sticky || (spec.kind === 'plasma' && spec.source === 'lance' && spec.lanceMod === 'implosion') || qvSpecial
      || spec.tripwire || spec.tandem || spec.bunker || (spec.airburstDist ?? 0) > 0) {
      tag = this.nextTag = this.nextTag % 0xffff + 1;
      event.i = tag;
    }
    if (spec.gravity) event.g = mm(Math.abs(spec.gravity));
    if (spec.lifetime !== undefined) event.l = mm(spec.lifetime);
    if (spec.fuse) event.fu = mm(spec.fuse);
    if (spec.trail) event.tr = spec.trail;
    if (spec.size !== undefined && spec.size !== 1) event.sz = mm(spec.size);
    if (spec.tracer) event.tc = spec.tracer;
    if (spec.explosion) event.x = 1;
    if (spec.wired) event.w = 1;
    if (spec.flak) event.fk = 1;
    if (spec.sticky) event.st = 1;
    if (spec.charge) event.ch = CHARGE_KINDS.indexOf(spec.charge) + 1;
    if (spec.wp) event.wp = 1;
    if (spec.thermo) event.tb = 1;
    if (spec.cluster) event.cl = 1;
    if (spec.kind === 'plasma' && spec.source === 'lance') {
      if (spec.lanceMod === 'arc') event.lm = LANCE_BALL_WIRE.arc;
      else if (spec.lanceMod === 'implosion') event.lm = LANCE_BALL_WIRE.implosion;
    }
    if (spec.tandem) event.td = 1;
    if (spec.bunker) event.bk = 1;
    if (spec.siege) event.sg = 1;
    if (spec.tripwire) event.tw = 1;
    if (spec.airburstDist !== undefined && spec.airburstDist > 0) event.ab = mm(spec.airburstDist);
    if (spec.turnRate) {
      event.q = [mm(spec.turnRate), mm(spec.steerDelay ?? 0), mm(spec.weave ?? 0), mm(spec.accel ?? 0), mm(spec.topSpeed ?? 0)];
      const uid = (spec.target as { uid?: number } | null | undefined)?.uid;
      if (typeof uid === 'number') {
        event.tg = uid;
        if (!isEnemyTarget(spec.target)) event.tk = 1;
      }
    }
    const h = spec.helix;
    if (h) event.hx = [unit(h.phase), mm(h.reach), mm(h.radius), mm(h.pitch), mm(h.startRadius), mm(h.convergence)];
    if (qvSpecial && spec.quiver) event.qv = encodeQuiverWire(spec.quiver);
    this.send(event);
    return tag;
  }

  /** The local player's own round `tag` went off at `at` (Projectiles.explode): the others' copies of it end there. */
  landed(tag: number, at: THREE.Vector3): void {
    this.send({ t: 'loop', k: 'proj', i: tag, at: point(at) });
  }

  /**
   * The local player's own planted charge `tag` took hold (Projectiles.stickCharge): the others' copies go to the same
   * place. `uid` above 0: on bone `bone` of that enemy, `at` and `axis` in the bone's own space. Else in the world.
   */
  stuck(tag: number, at: THREE.Vector3, axis: THREE.Vector3, uid: number, bone: number): void {
    const event: LoopEvent = { t: 'loop', k: 'stick', i: tag, at: point(at), n: [unit(axis.x), unit(axis.y), unit(axis.z)] };
    if (uid > 0 && bone >= 0) {
      event.e = uid;
      event.b = bone;
    } else if (uid < 0) event.v = -uid;
    this.send(event);
  }

  requestVehiclePop(tag: number): void { this.send({ t: 'loop', k: 'pop', i: tag }); }
  /** The local player has called their own planted IED `tag`: its copies ring too. */
  rang(tag: number): void { this.send({ t: 'loop', k: 'ring', i: tag }); }

  /** Quiver Spotter paint: tells teammates to outline `uid` (a vehicle's when `vehicle`) and apply the +25% damage bonus. */
  spotted(uid: number, vehicle = false): void {
    if (uid > 0) this.send(vehicle ? { t: 'loop', k: 'spot', e: uid, vk: 1 } : { t: 'loop', k: 'spot', e: uid });
  }

  /** Guest: the gun in hand is told again (the host shows the others whatever it last heard). */
  resay(): void { this.kitSent = null; this.kitIn = 0; }

  /** Host: a connection that is gone takes the gun it was last told to hold, and its budget, with it. */
  forgetPeer(id: string): void {
    this.kits.delete(id);
    this.side.delete(id);
    for (const [slot, held] of this.held) if (held.owner === id) this.held.delete(slot);
  }

  update(): void {
    const { ctx } = this.w;
    this.kitIn -= ctx.time.realDt;
    if (this.kitIn > 0) return;
    this.kitIn = KIT_EVERY;
    for (const remote of this.w.session.remotes.values()) this.applyKit(remote);
    this.sendKit();
  }

  private sendKit(): void {
    if (!this.w.ready) return;
    const { current: weapon, fitted, fittedVersion } = this.w.ctx.weapons;
    const last = this.kitSent;
    if (last?.weapon === weapon && this.kitVersion === fittedVersion) return;
    this.kitVersion = fittedVersion;
    const mods = equippedMods(weapon, fitted);
    if (last?.weapon === weapon && last.mods.length === mods.length && mods.every((id, i) => last.mods[i] === id)) return;
    const event: KitEvent = { t: 'held', weapon, mods };
    this.kitSent = event;
    if (this.w.hosting) this.kits.set(this.w.session.lobby.you ?? 'host', { ...event, slot: this.w.session.lobby.me?.slot });
    this.send(event);
  }

  /** Host: a guest has arrived in the world (team.ts): they are told what everyone already holds. */
  catchUp(id: string): void {
    if (!this.w.hosting) return;
    for (const [owner, kit] of this.kits) if (owner !== id) this.w.send(kit, id);
  }

  // -------------------------------------------------------------------------------------------
  // The host's checks
  // -------------------------------------------------------------------------------------------

  /** Host: a guest's shot, checked, drawn here and passed on to the other guests. */
  private fireIn(value: FireEvent, from: string, now: number): void {
    if (this.late) this.late.with(from, now, 'fire', (remote, at) => this.fireNow(value, from, at, remote));
    else { const remote = this.w.sender(from, now); if (remote) this.fireNow(value, from, now, remote); }
  }

  private fireNow(value: FireEvent, from: string, now: number, remote: RemotePlayer): void {
    if (!validVec(value.origin) || !validVec(value.dir) || Math.hypot(...value.dir) < 0.001 || this.far(remote, value.origin, from)
      || this.w.life(from).down || !this.w.validator.acceptFire(from, 0, value.weapon, now)) return;
    const event = { ...value, slot: remote.player.slot };
    if (event.move !== undefined && (event.k !== 'swing' || !swingMove(event.move))) delete event.move;
    if (event.duration !== undefined && (event.k !== 'swing' || !swingDuration(event.duration))) delete event.duration;
    this.draw(event);
    this.w.relay(event, from);
  }

  /** Host: check, draw and relay a guest's projectile, loop end, swing effect or reload. */
  private sideIn(value: SideEvent, from: string, now: number): void {
    if (this.late) this.late.with(from, now, value?.t ?? 'side', (remote, at) => this.sideNow(value, from, at, remote));
    else { const remote = this.w.sender(from, now); if (remote) this.sideNow(value, from, now, remote); }
  }

  private sideNow(value: SideEvent, from: string, now: number, remote: RemotePlayer): void {
    if (this.w.life(from).down) return;
    const second = Math.floor(now / 1000);
    let side = this.side.get(from);
    if (!side) this.side.set(from, side = { second, round: 0, end: 0, loop: 0, mfx: 0, reload: 0 });
    if (side.second !== second) { side.second = second; side.round = side.end = side.loop = side.mfx = side.reload = 0; }
    const kind = value.t === 'loop' && (value.k === 'proj' || value.k === 'pop') ? 'end' : value.t;
    if (++side[kind] > PER_SECOND[kind]) { this.dropped++; return; }
    if (value.t === 'round' && (!validVec(value.o) || this.far(remote, value.o, from))) return;
    // A swing's effects are round the swinger: a flying slash's rings may be a long way off, never across the map.
    if (value.t === 'mfx') {
      const eye = attackEye(remote);
      if (!validVec(value.a) || Math.hypot(value.a[0] - eye[0], value.a[2] - eye[2]) > 80) return;
    }
    if (value.t === 'loop') {
      if (value.k === 'pop') {
        this.vehiclePop(value, remote.player.slot, from);
        return;
      }
      if (value.k === 'stick' && value.v !== undefined && !this.vehicleHold(value, remote.player.slot, from)) return;
      if ((value.k === 'proj' || (value.k === 'stick' && value.v === undefined)) &&
          this.vehicleShot(remote.player.slot, value.i)?.vehicleSticky) return;
    }
    const event = { ...value, slot: remote.player.slot };
    if (event.t === 'round') this.drawProjectile(event);
    else if (event.t === 'mfx') this.drawMelee(event);
    else if (event.t === 'reload') this.drawReload(event);
    else this.drawLoop(event);
    this.w.relay(event, from);
  }

  private vehicleShot(slot: number, id: number | undefined) {
    if (!finite(id, 1, 0xffff) || !Number.isInteger(id)) return undefined;
    const tag = (slot << 16) | id;
    const active = (this.w.ctx.combat as Combat | undefined)?.projectiles?.active;
    if (!active) return undefined;
    for (let i = 0; i < active.length; i++) {
      const shot = active[i]!;
      if (shot.live && shot.cosmetic && shot.tag === tag && shot.sticky && shot.kind === 'shell'
        && (shot.source === 'satchel' || shot.source === 'mgl')) return shot;
    }
    return undefined;
  }

  private vehicleHold(event: LoopEvent, slot: number, from: string): boolean {
    if (!validHullKey(event.v) || !validVec(event.at) || !validVec(event.n) || event.e !== undefined || event.b !== undefined) return false;
    const shot = this.vehicleShot(slot, event.i);
    if (!shot || (shot.vehicleSticky && shot.hold.carrierLink?.current?.root.parent)) return false;
    const { ctx } = this.w;
    const link = carrierLinks(ctx).get(event.v);
    if (!link?.current?.root.parent || !link.reach) return false;
    const at = this.at.set(...event.at);
    if (at.lengthSq() > link.reach ** 2 || Math.abs(this.normal.set(...event.n).lengthSq() - 1) > 0.02) return false;
    const contact = link.current.object.localToWorld(at);
    const ping = Math.min(500, this.w.session.lobby.pingOf?.(from) ?? 250);
    const speed = shot.source === 'satchel' ? TUNING.satchel.speed : WEAPONS.mgl.grenade!.speed;
    const slack = 1.5 + speed * (0.12 + ping / 1000);
    return shot.position.distanceToSquared(contact) <= slack ** 2;
  }

  private vehiclePop(event: LoopEvent, slot: number, from: string): void {
    if (!finite(event.i, 1, 0xffff) || !Number.isInteger(event.i)) return;
    const shot = this.vehicleShot(slot, event.i);
    let resolved = false;
    if (shot?.vehicleSticky) {
      const satchel = shot.source === 'satchel';
      const tuning = satchel ? TUNING.satchel : WEAPONS.mgl.grenade!;
      const blast = this.vehicleBlast;
      const own = special(shot.charge) ? CHARGES[shot.charge as Exclude<ChargeKind, 'demo'>] : null;
      blast.kind = own ? (shot.charge === 'ied' ? 'siege' : shot.charge === 'tankmine' ? 'barrel' : 'shell') : satchel ? 'barrel' : 'grenade';
      blast.radius = (own ?? tuning).radius;
      blast.damage = (own ?? tuning).blast;
      blast.wreck = satchel && !shot.charge ? TUNING.satchel.wreck : undefined;
      blast.source = shot.source;
      blast.remoteSelf = from;
      blast.selfDamage = satchel ? TUNING.satchel.selfDamage : undefined;
      blast.playerPush = satchel ? TUNING.satchel.playerPush : undefined;
      blast.scale = satchel ? TUNING.satchel.scale : undefined;
      blast.shake = satchel ? TUNING.satchel.shake : undefined;
      resolved = (this.w.ctx.combat as Combat).projectiles.popVehicleSticky((slot << 16) | event.i, from, blast);
    }
    this.send({ t: 'loop', k: 'pop', slot, i: event.i }, resolved ? undefined : from);
  }

  private kitIn_(value: KitEvent, from: string, now: number): void {
    const player = this.w.session.lobby.players.find(p => p.id === from);
    if (!player || !this.validKit(value)) return;
    const event: KitEvent = { t: 'held', weapon: value.weapon, mods: value.mods.slice(), slot: player.slot };
    this.kits.set(from, event);
    // Keep held and fire in the same queue when the guest's first pose has not arrived yet.
    // A kit still goes through if the pose takes too long, so the next shot can use it.
    const apply = () => {
      this.drawKit(event, from);
      this.w.relay(event, from);
    };
    if (this.late) this.late.with(from, now, 'held', apply, apply);
    else apply();
  }

  private validKit(value: KitEvent): boolean {
    return typeof value.weapon === 'string' && Object.hasOwn(WEAPONS, value.weapon) && validMods(value.weapon, value.mods);
  }

  /** True when `origin` is not where the host has that guest's body, by more than lag and a dash explain (`originSlack`). */
  private far(remote: RemotePlayer, origin: Vec, from: string): boolean {
    const eye = attackEye(remote);
    return Math.hypot(origin[0] - eye[0], origin[1] - eye[1], origin[2] - eye[2]) >= originSlack(this.w.session.lobby.pingOf?.(from));
  }

  // -------------------------------------------------------------------------------------------
  // Drawing
  // -------------------------------------------------------------------------------------------

  /** The friend in `slot`, if their body is here and has its weapons watcher. */
  private remote(slot: number | undefined): RemotePlayer | undefined {
    for (const remote of this.w.session.remotes.values()) if (remote.player.slot === slot && remote.watcher) return remote;
    return undefined;
  }

  private draw(event: FireEvent): void {
    if (!validVec(event.origin) || !validVec(event.dir) || !Object.hasOwn(WEAPONS, event.weapon)) return;
    const remote = this.remote(event.slot);
    if (!remote) return;
    this.applyKit(remote);
    this.drawn.fire++;
    const dir = this.dir.set(event.dir[0], event.dir[1], event.dir[2]);
    if (dir.lengthSq() < 1e-6) return;
    dir.normalize();
    const note = this.note;
    const flags = finite(event.f, 0, 255) ? event.f : 0;
    note.kind = event.k === 'rail' || event.k === 'beam' || event.k === 'overbeam' || event.k === 'ball' || event.k === 'giant' || event.k === 'overgiant' || event.k === 'hose' || event.k === 'swing'
      || event.k === 'punt' || event.k === 'grab' ? event.k : 'gun';
    note.uid = finite(event.u, 1, 0x7fffffff) ? Math.floor(event.u) : 0;
    note.dist = finite(event.d, 0, 64) ? event.d : 0;
    note.left = (flags & 1) !== 0;
    note.alt = (flags & 2) !== 0;
    note.barrel = flags >> 2;
    // No more rounds than the biggest scatter in the game fires at once (the Mattock's 140 darts under a pellet perk's triple).
    note.rays = event.n === undefined ? 1 : finite(event.n, 0, MAX_RAYS) ? Math.floor(event.n) : 0;
    note.cone = finite(event.c, 0, 1.2) ? event.c : 0;
    note.seed = finite(event.s, 0, 0xffffffff) ? event.s >>> 0 : 0;
    note.aimed = false;
    note.tracer = finite(event.tc, 1, PERK_TRACERS.length) ? PERK_TRACERS[Math.floor(event.tc) - 1]! : null;
    if (note.kind === 'swing') {
      const told = note.swing!;
      told.heavy = (flags & 1) !== 0;
      told.energy = (flags & 2) !== 0;
      told.sound = typeof event.snd === 'string' && /^[a-z0-9_]{1,40}$/.test(event.snd) ? event.snd : '';
      told.pitch = finite(event.p, 0.25, 4) ? event.p : 1;
      // The note is reused. A legacy swing must not inherit the last player's move or speed.
      told.move = swingMove(event.move) ? event.move : undefined;
      told.duration = swingDuration(event.duration) ? event.duration : undefined;
      note.left = note.alt = false;
      note.barrel = 0;
    }
    remote.watcher.fire(event.weapon as WeaponId, this.origin.set(event.origin[0], event.origin[1], event.origin[2]), dir, note);
  }

  private drawReload(event: ReloadEvent): void {
    if (!validReload(event)) return;
    const remote = this.remote(event.slot);
    if (!remote) return;
    this.applyKit(remote);
    this.drawn.reload++;
    remote.watcher.reload(event.weapon, event.d, event.e === 1, event.n ?? 0, event.l === 1);
  }

  private drawLoop(event: LoopEvent): void {
    if (event.k === 'pop') {
      if (this.w.hosting || !finite(event.slot, 0, 3) || !finite(event.i, 1, 0xffff)) return;
      const local = event.slot === this.w.session.lobby.me?.slot;
      const tag = local ? event.i : (event.slot << 16) | event.i;
      (this.w.ctx.combat as Combat).projectiles.endVehicleSticky(tag, local);
      return;
    }
    if (event.k !== 'beam' && event.k !== 'giant' && event.k !== 'hose' && event.k !== 'spin' && event.k !== 'whine' && event.k !== 'proj' && event.k !== 'stick' && event.k !== 'spot' && event.k !== 'ring') return;
    const remote = this.remote(event.slot);
    if (!remote) return;
    this.drawn.loop++;
    if (event.k === 'spot') {
      if (finite(event.e, 1, 0xffffffff)) {
        spotterMarkUid(this.w.ctx, Math.floor(event.e), this.w.ctx.time.elapsed, event.vk === 1 ? SPOT_VEHICLE : SPOT_ENEMY);
      }
      return;
    }
    if (event.k === 'ring') {
      if (finite(event.i, 1, 0xffff)) remote.watcher.rang(event.i);
      return;
    }
    const at = validVec(event.at) ? this.at.set(event.at[0], event.at[1], event.at[2]) : null;
    if (event.k === 'proj') {
      if (at && finite(event.i, 1, 0xffff)) remote.watcher.landed(event.i, at);
      return;
    }
    if (event.k === 'stick') {
      if (!at || !validVec(event.n) || !finite(event.i, 1, 0xffff)) return;
      if (event.v !== undefined) {
        if (validHullKey(event.v)) {
          remote.watcher.stuck(event.i, at, this.normal.set(...event.n), -event.v, -1);
        }
        return;
      }
      const onBody = finite(event.e, 1, 0xffffffff) && finite(event.b, 0, 255);
      // On a body the point is within the bone's own space, an arm's length at most: anything further is not a charge on him.
      if (onBody && at.lengthSq() > 16) return;
      remote.watcher.stuck(event.i, at, this.normal.set(event.n[0], event.n[1], event.n[2]), onBody ? event.e! : 0, onBody ? Math.floor(event.b!) : -1);
      return;
    }
    const normal = validVec(event.n) ? this.normal.set(event.n[0], event.n[1], event.n[2]).normalize() : null;
    remote.watcher.loop(event.k, at, normal, event.on === 1);
  }

  private drawProjectile(event: ProjEvent): void {
    const kind = event.k as ProjectileSpec['kind'];
    if (!PROJECTILES.includes(kind) || !validVec(event.o) || !validVec(event.v) || typeof event.src !== 'string') return;
    const returnedFlash = kind === 'grenade' && event.src === THROWBACK.flashSource;
    if (!returnedFlash && event.src !== 'grenade' && event.src !== 'sword_ricochet' && event.src !== 'sword_deflect' && event.src !== 'sword_parry' && !Object.hasOwn(WEAPONS, event.src)) return;
    const remote = this.remote(event.slot);
    if (!remote) return;
    const spec = this.spec;
    spec.origin.set(event.o[0], event.o[1], event.o[2]);
    spec.velocity.set(event.v[0], event.v[1], event.v[2]);
    if (spec.velocity.length() > 400) return;
    spec.kind = kind;
    spec.source = event.src;
    spec.damage = 1;
    spec.gravity = finite(event.g, 0, 100) ? event.g : undefined;
    spec.lifetime = finite(event.l, 0, 30) ? event.l : undefined;
    spec.fuse = finite(event.fu, 0, 30) ? event.fu : undefined;
    spec.trail = TRAILS.includes(event.tr as ProjectileTrail) ? event.tr as ProjectileTrail : undefined;
    spec.size = finite(event.sz, 0.05, 20) ? event.sz : undefined;
    spec.tracer = typeof event.tc === 'string' && event.tc.length <= 16 ? event.tc as TracerKind : undefined;
    // Its blast is the shooter's game's to send (`boom`): this copy only has to know that it ends in one.
    spec.explosion = event.x === 1 ? { radius: 1, damage: 0, kind: 'rocket' } : undefined;
    spec.wired = event.w === 1;
    spec.flak = event.fk === 1;
    spec.sticky = event.st === 1;
    spec.charge = event.src === 'satchel' && finite(event.ch, 1, CHARGE_KINDS.length) ? CHARGE_KINDS[Math.floor(event.ch) - 1] : undefined;
    spec.wp = event.wp === 1;
    spec.thermo = event.tb === 1;
    spec.cluster = event.cl === 1;
    spec.lanceMod = kind === 'plasma' && event.src === 'lance'
      ? (event.lm === LANCE_BALL_WIRE.arc ? 'arc' : event.lm === LANCE_BALL_WIRE.implosion ? 'implosion' : undefined)
      : undefined;
    spec.tandem = event.td === 1;
    spec.bunker = event.bk === 1;
    spec.siege = event.sg === 1;
    spec.tripwire = event.tw === 1;
    spec.airburstDist = finite(event.ab, 0.5, 500) ? event.ab : undefined;
    const q = Array.isArray(event.q) && event.q.length === 5 && event.q.every(n => finite(n, 0, 1000)) ? event.q : null;
    spec.turnRate = q ? q[0] : undefined;
    spec.steerDelay = q ? q[1] : undefined;
    spec.weave = q ? q[2] : undefined;
    spec.accel = q ? q[3] : undefined;
    spec.topSpeed = q ? q[4] : undefined;
    let target: ProjectileSpec['target'] = null;
    if (q && finite(event.tg, 1, 0xffffffff)) {
      // Enemies and vehicles count their uids separately: `tk` says which list the number is in.
      if (event.tk === 1) {
        const vehicles = this.w.ctx.enemies.vehicles;
        if (vehicles && typeof vehicles.paintable === 'function') {
          const hulls = this.hulls;
          const n = vehicles.paintable(hulls);
          for (let i = 0; i < n; i++) {
            const h = hulls[i]!;
            if ((h as { uid?: number }).uid === event.tg && !isEnemyTarget(h)) { target = h; break; }
          }
          hulls.length = 0;
        }
      } else {
        const alive = this.w.ctx.enemies.alive;
        for (let i = 0; i < alive.length; i++) if (alive[i]!.uid === event.tg) { target = alive[i]!; break; }
      }
    }
    spec.target = target;
    const h = Array.isArray(event.hx) && event.hx.length === 6 && event.hx.every(n => finite(n, -1000, 1000)) ? event.hx : null;
    spec.helix = h ? { phase: h[0]!, reach: h[1]!, radius: h[2]!, pitch: h[3]!, startRadius: h[4]!, convergence: h[5]! } : undefined;
    spec.quiver = event.qv && decodeQuiverWire(event.qv, this.quiverRound) ? this.quiverRound : undefined;
    spec.tag = finite(event.i, 1, 0xffff) ? event.i : 0;
    this.drawn.round++;
    remote.watcher.launch(spec);
  }

  private drawMelee(event: MeleeFxEvent): void {
    if (!validVec(event.a) || !MELEE_FX.includes(event.k)) return;
    // A kick's boot: a move that kicks the dead, at no more than the hardest punt any kick can make, a kick's reach away.
    if (event.k === 'kick' && (typeof event.l !== 'string' || !Object.hasOwn(KICK_RULES.corpse.throws, event.l)
      || !finite(event.x, 0, KICK_PUNT_MAX) || !finite(event.y, 0, KICK_RANGE_MAX) || !validVec(event.b))) return;
    // A hard kick's burst: a throw speed no kick passes, along a way.
    if (event.k === 'kickBurst' && (!finite(event.x, 0, KICK_BURST_SPEED_MAX) || !validVec(event.b))) return;
    // A flurry stab into a held body: a blade's line, and no more damage than a stab can do.
    if (event.k === 'stab' && (!finite(event.x, 0, STAB_DAMAGE_MAX) || !validVec(event.b))) return;
    // A katana ricochet/parry tracer: world end point required.
    if (event.k === 'ricochet' && !validVec(event.b)) return;
    const remote = this.remote(event.slot);
    if (!remote) return;
    const e = this.mfx;
    e.kind = event.k;
    e.a.set(event.a[0], event.a[1], event.a[2]);
    if (validVec(event.b)) e.b.set(event.b[0], event.b[1], event.b[2]);
    else e.b.set(0, 1, 0);
    if (validVec(event.c)) e.c.set(event.c[0], event.c[1], event.c[2]);
    else e.c.set(1, 0, 0);
    e.x = finite(event.x, 0, 0xffffff) ? event.x : 0;
    e.y = finite(event.y, 0, 100) ? event.y : 0;
    e.look = typeof event.l === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(event.l) ? event.l : '';
    e.uid = event.k === 'stab' && finite(event.u, 1, 0xffffffff) ? Math.round(event.u) : undefined;
    this.drawn.mfx++;
    remote.watcher.meleeFx(e);
  }

  /** What the local player is doing with their gun now, as the bits their pose carries (pose.ts DOING). */
  doing(): number {
    const { ctx } = this.w;
    const w = ctx.weapons;
    let flags = 0;
    if (performance.now() < this.stimUntil) flags |= DOING.stim;
    // The Quiver's wire seeker too: its missiles follow the crosshair on every screen.
    if ((ROCKET_LASER.sight && WEAPONS[w.current].laser === true) || (QUIVER_WIRE.on && w.current === 'quiver')) flags |= DOING.laser;
    if (w.current === 'lance' && w.charge > 0) flags |= DOING.charge | (LANCE_LOOK.ball ? DOING.ball : 0);
    if (w.shield?.active) flags |= DOING.shield;
    if (w.guarding) flags |= DOING.guard;
    if (w.parrying) flags |= DOING.parry;
    return flags;
  }

  private applyKit(remote: RemotePlayer): void {
    // Other modules' tests can stand a bare body in for a friend.
    const watcher = remote.watcher;
    if (!watcher || watcher.held) return;
    const kit = this.held.get(remote.player.slot)?.kit;
    if (kit) watcher.hold(kit.weapon, kit.mods);
  }

  private drawKit(event: KitEvent, owner?: string): void {
    if (!this.validKit(event) || !finite(event.slot, 0, 3)) return;
    this.held.set(event.slot, { kit: event, owner });
    this.drawn.held++;
    this.remote(event.slot)?.watcher.hold(event.weapon, event.mods);
  }
}

function validReload(event: ReloadEvent): boolean {
  return typeof event.weapon === 'string' && Object.hasOwn(WEAPONS, event.weapon) && finite(event.d, 0.01, 10)
    && (event.e === 0 || event.e === 1)
    && (event.n === undefined || (finite(event.n, 1, 16) && Number.isInteger(event.n)))
    && (event.l === undefined || (event.l === 1 && (event.weapon === 'gimlet' || event.weapon === 'bodkin')));
}

/** The kinds a swing or a kick may draw (core/gameplay.ts MeleeFx). */
const MELEE_FX: readonly MeleeFx['kind'][] = ['slash', 'ring', 'thrust', 'streaks', 'slam', 'sound', 'kick', 'kickBurst', 'deflect', 'ricochet', 'hold', 'pull', 'stab'];
/** The fastest a kick throws a man (the flying knee's cap, 152), with room: a burst's size. */
const KICK_BURST_SPEED_MAX = 200;
/** The most a flurry stab into a held body says it did (`stab`): a flurry stab is 41 at Blood Thirst's 1, under the 6x cap 250. */
const STAB_DAMAGE_MAX = 1000;
/** The hardest punt a kick can make: the hardest row of 3.10 at full speed scale (17 x 100 x 1.75), with room. */
const KICK_PUNT_MAX = Math.ceil(Math.max(...Object.values(KICK_RULES.corpse.throws).map(r => r![0])) * KICK_RULES.corpse.impulsePer * KICK_RULES.speedScale.max * 1.1);
/** A kick's punt reaches the move's reach + `rangeAdd`: the longest is under 5 m. */
const KICK_RANGE_MAX = 6;

/** For a peer that is behind: which of this module's events may be left out (net/pressure.ts). A fact never is. */
export const REMOTE_FIRE_WIRE: import('../pressure').WireClasses<WeaponEvent | KataEvent> = { fire: 'cosmetic', mfx: 'cosmetic', loop: 'fact', round: 'cosmetic', held: 'fact', reload: 'cosmetic', kata: 'fact' };
