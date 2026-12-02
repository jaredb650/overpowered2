/**
 * TIAMAT in co-op. One TIAMAT, the host's: its AI, damage, threat memory and choices run there only. Every guest draws a copy
 * of him (allies/tiamat/puppet.ts) from what the host sends:
 *
 * - his pose, 20 times a second, as a fixed binary record on the unreliable `world` lane (tiamatWire.ts, side kind
 *   `SIDE.tiamat`, 79 to 121 bytes): drawn a little in the past between two records, as the enemies are (motion.ts);
 * - his effects and sounds as the host's own calls recorded (`tfx`, cosmetic: may be left out for a guest that is behind)
 *   and his looped sounds' starts and stops (`tloop`, facts), played with each screen's own effects and mix
 *   (allies/tiamat/presentation.ts);
 * - what a guest must fly or hold itself (`tcue`, facts): palm orbs, a car or tank lifted, thrown or dropped;
 * - deploy, recall and destruction (`tlife`, facts), each deploy under a new generation number: anything of an older one
 *   that arrives late is dropped, and a closed generation never comes back;
 * - his lines (`tsay`, facts): the host picks every line, for every player in earshot of him (150 m); each screen says it
 *   with its own voice settings, from where it draws him; a line with no clip yet shows its subtitle only.
 *
 * A guest's own shot on its copy goes to the host as a claim (`tshot`), checked (authority.ts `ally`), moved back to where
 * he stood when the guest saw him (up to 750 ms), tested against the host's own copy of his shape and applied as the host
 * player's shot is. The host's sparks and sounds for it go to everyone but the shooter, who drew its own at once. A guest's
 * [E] TALK goes to the host (`ttalk`), which checks reach and life and answers for everyone near.
 *
 * The host deploys and recalls him (the terminal is shown off on guests). The docs: docs/notes/coop.md, "TIAMAT".
 */
import * as THREE from 'three';
import type { TiamatAlly } from '../../allies/tiamat/controller';
import { TIAMAT_LINES, type TiamatLine, type TiamatSubject } from '../../allies/tiamat/lines';
import { copyPoseState, createPoseState, OP, tiamatBuilt, POSE_ANGLES, POSE_FLAG, POSE_UNITS, type TiamatPoseState, type TiamatPresenter } from '../../allies/tiamat/presentation';
import type { TiamatPuppet } from '../../allies/tiamat/puppet';
import { TIAMAT_CHAT_EARSHOT } from '../../allies/tiamat/radio';
import { TALK_RANGE } from '../../allies/tiamat/talk';
import type { Wreck } from '../../enemies/vehicles/wreck';
import type { WireClasses } from '../pressure';
import type { WorldContext, WorldModule } from './context';
import { HostClock, MotionBuffer, motionSample, SendClock } from './motion';
import { SIDE } from './sideList';
import type { Targeting } from './targeting';
import { decodePose, encodePose, POSE_MOST_BYTES, type PoseHead } from './tiamatWire';
import type { Vehicles } from './vehicles';
import { validVec, type Vec } from './wire';

export type TiamatEvent =
  /** Host: he deployed (`dep`), was recalled (`rec`) or destroyed (`dead`), as generation `g`. `s`: say nothing of it (catch-up, a new run). */
  | { t: 'tlife'; g: number; op: 'dep' | 'rec' | 'dead'; p: Vec; yaw: number; hp: number; max: number; s?: 1 }
  /** Host: his recorded effects and sounds since the last frame (presentation.ts `OP`). */
  | { t: 'tfx'; g: number; l: unknown[] }
  /** Host: his looped sounds started, changed or stopped (the same rows, never left out). */
  | { t: 'tloop'; g: number; l: unknown[] }
  /** Host: a palm orb left his hand (`orb`) or went off (`orbx`); a car was lifted (`carry`), thrown (`launch`) or let go (`drop`). */
  | { t: 'tcue'; g: number; k: 'orb' | 'orbx' | 'carry' | 'launch' | 'drop' | 'rkt'; i?: number; p?: Vec; v?: Vec; c?: 1; wid?: number; hh?: number; sl?: number }
  /** Host: he says line `id` (lines.ts), about `sub`. */
  | { t: 'tsay'; g: number; id: string; sub?: string }
  /** Guest to host: my [E] TALK (`o`: held, an order), request number `r`. */
  | { t: 'ttalk'; g: number; o?: 1; r: number }
  /**
   * Guest to host: my shot `n` struck my copy of him: from `o` along `d` (up to `m` metres) for `a` of damage from `s`, as
   * I saw him at the host's time `at`. With `r`: my blast went off at `o` with that radius. With `rk`: my rocket (its round
   * tag) reached him at `o` and is held, not gone off: the host decides whether he catches it or it hits him.
   */
  | { t: 'tshot'; g: number; n: number; at: number; o: Vec; d: Vec; m: number; a: number; s: string; r?: number; rk?: number };

export const TIAMAT_WIRE: WireClasses<TiamatEvent> = { tlife: 'fact', tfx: 'cosmetic', tloop: 'fact', tcue: 'fact', tsay: 'fact', ttalk: 'fact', tshot: 'fact' };

/** Ms between two pose records: the boss rate (a leap, a claw's grip and his aim read badly at 5 Hz). */
export const TIAMAT_POSE_MS = 50;
/** How far back the host moves him for a guest's shot, at most, ms. */
const REWIND_MS = 750;
const HISTORY = 24;
/** A guest's [E] TALK presses heard per second at most; reach slack on top of the prompt's own range, metres. */
const TALK_GAP_MS = 250;
const TALK_SLACK = 3;
/** Metres a claimed shot may start from the host's copy of the shooter's eye. */
const EYE_SLACK = 15;
/** A cue for a wreck a guest has not been told of yet waits this long for it, ms. */
const CUE_WAIT_MS = 2000;
const POSE_RING = 8;

const LINES = new Map<string, TiamatLine>(TIAMAT_LINES.map(l => [l.id, l]));
const SUBJECTS: ReadonlySet<string> = new Set(['rifleman', 'gunner', 'sniper', 'rocketeer', 'shotgunner', 'juggernaut', 'drone', 'tank', 'car', 'truck', 'heli', 'jet', 'player']);
const vec = (v: THREE.Vector3): Vec => [Math.round(v.x * 100) / 100, Math.round(v.y * 100) / 100, Math.round(v.z * 100) / 100];
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

interface CallIns {
  tiamatIfBuilt?: TiamatAlly | null;
  tiamatPuppet?: () => TiamatPuppet;
}

/** Blends two decoded poses: continuous inputs and angles at `k`, the discrete ones (action, pose, flags) from `a`. */
export function blendPose(a: TiamatPoseState, b: TiamatPoseState, k: number, out: TiamatPoseState): TiamatPoseState {
  copyPoseState(a, out);
  if (k <= 0) return out;
  const t = Math.min(1, k);
  for (let i = 0; i < POSE_UNITS.length; i++) out.units[i] = a.units[i]! + (b.units[i]! - a.units[i]!) * t;
  for (let i = 0; i < POSE_ANGLES.length; i++) out.angles[i] = a.angles[i]! + wrap(b.angles[i]! - a.angles[i]!) * t;
  out.speed = a.speed + (b.speed - a.speed) * t;
  out.hp = a.hp + (b.hp - a.hp) * t;
  out.shield = a.shield + (b.shield - a.shield) * t;
  // A pose's phase runs on through the same pose; a new pose starts at its own phase (switched at the record's stamp).
  if (a.claw === b.claw && b.clawPhase >= a.clawPhase) out.clawPhase = a.clawPhase + (b.clawPhase - a.clawPhase) * t;
  if (a.action === b.action) {
    out.actionClock = a.actionClock + (b.actionClock - a.actionClock) * t;
    if (b.beam >= a.beam) out.beam = a.beam + (b.beam - a.beam) * t;
  }
  if (a.flags & b.flags & POSE_FLAG.aim) out.aim.lerpVectors(a.aim, b.aim, t);
  if (a.flags & b.flags & POSE_FLAG.throwDir) out.throwDir.lerpVectors(a.throwDir, b.throwDir, t).normalize();
  if (a.flags & b.flags & POSE_FLAG.beams) { out.beamL.lerpVectors(a.beamL, b.beamL, t); out.beamR.lerpVectors(a.beamR, b.beamR, t); }
  return out;
}

export class TiamatNet implements WorldModule, TiamatPresenter {
  /** What was sent and drawn, for the proofs and the tests. */
  readonly books = {
    posePackets: 0, poseBytes: 0, rocketsCaught: 0, rocketsLate: 0, rocketCopies: 0, rocketsSent: 0, rocketsRetired: 0, fxEvents: 0, fxRows: 0, loopRows: 0, cues: 0, lines: 0,
    posesIn: 0, posesBad: 0, posesOld: 0, fxPlayed: 0, linesSaid: 0,
    shotsSent: 0, shotsIn: 0, shotsApplied: { weak: 0, armour: 0, shield: 0, blast: 0, miss: 0 }, shotsRefused: {} as Record<string, number>,
    talkSent: 0, talkIn: 0, talkAnswered: 0, talkRefused: {} as Record<string, number>,
    /** Host: health each player's shots took off him, by lobby id. */
    damageBy: {} as Record<string, number>,
  };
  /** The deploy now on the field (0: none), and on a guest every generation up to this one is closed. */
  gen = 0;
  closedUpTo = 0;

  // Host
  private ally: TiamatAlly | null = null;
  private live = false;
  private readonly send = new SendClock(TIAMAT_POSE_MS);
  private readonly pose = createPoseState();
  private readonly buffer = new ArrayBuffer(POSE_MOST_BYTES);
  private readonly view = new DataView(this.buffer);
  private readonly bytes = new Uint8Array(this.buffer);
  private readonly head: PoseHead = { gen: 0, seq: 0, at: 0 };
  private seq = 0;
  private readonly history = Array.from({ length: HISTORY }, () => ({ at: -Infinity, x: 0, y: 0, z: 0, yaw: 0 }));
  private historyAt = 0;
  private talker: string | null = null;
  private answering = false;
  private readonly talkAt = new Map<string, number>();
  private offSaid: (() => void) | null = null;

  // Guest
  private puppet: TiamatPuppet | null = null;
  private readonly clock = new HostClock();
  private readonly motion = new MotionBuffer();
  private readonly sample = motionSample();
  private readonly ring = Array.from({ length: POSE_RING }, () => ({ at: -Infinity, s: createPoseState() }));
  private readonly decoded = createPoseState();
  private readonly drawn = createPoseState();
  private readonly guestHead: PoseHead = { gen: 0, seq: 0, at: 0 };
  private lastFrame = 0;
  private lastPoseAt = 0;
  private shotSerial = 0;
  private talkSerial = 0;
  private readonly waiting: { at: number; event: Extract<TiamatEvent, { t: 'tcue' }> }[] = [];

  constructor(private readonly w: WorldContext, private readonly vehicles: Vehicles, private readonly targeting: Targeting) {
    this.motion.interval = TIAMAT_POSE_MS;
    if (w.hosting) {
      tiamatBuilt.hook = ally => this.attachTo(ally as TiamatAlly);
      w.router.host('ttalk', (value, from, now) => this.talkIn(value, from, now));
      w.router.host('tshot', (value, from, now) => this.shotIn(value, from, now));
    } else {
      w.sideBytes(SIDE.tiamat, (bytes, now) => this.poseIn(bytes, now));
      w.router.guest('tlife', value => this.lifeIn(value));
      w.router.guest('tfx', value => this.fxIn(value));
      w.router.guest('tloop', value => this.fxIn(value));
      w.router.guest('tcue', (value, _from, now) => this.cueIn(value, now));
      w.router.guest('tsay', value => this.sayIn(value));
      w.listen('run:start', () => { if (this.gen) this.close(this.gen, 'rec', true); });
    }
  }

  private get callIns(): CallIns | undefined {
    return (this.w.ctx.progression as unknown as { callInsManager?: CallIns } | undefined)?.callInsManager;
  }

  /** Guest: the copy drawn here, once the host has deployed him. For the proofs. */
  get copy(): TiamatPuppet | null { return this.puppet; }

  // ==== Host ===========================================================================================================

  private attach(): void {
    this.attachTo(this.callIns?.tiamatIfBuilt ?? null);
  }

  private attachTo(ally: TiamatAlly | null): void {
    if (!ally || ally === this.ally) return;
    this.detach();
    if (!ally) return;
    this.ally = ally;
    ally.presenter = this;
    ally.tap.on = true;
    ally.radio.earshot = pos => this.anyoneHears(pos);
    ally.radio.talkLookFrom = () => this.talkerHead();
    this.offSaid = ally.radio.onSaid((line, subject) => this.said(line, subject));
    // Deployed before this world was listening (a solo deploy, then a guest's arrival): this is his first generation here.
    if (ally.deployed && ally.alive) this.lifecycle('deploy', true);
  }

  private detach(): void {
    const ally = this.ally;
    if (!ally) return;
    if (ally.presenter === this) ally.presenter = null;
    ally.tap.on = false;
    ally.tap.reset();
    ally.radio.earshot = null;
    ally.radio.talkLookFrom = null;
    this.offSaid?.();
    this.offSaid = null;
    this.ally = null;
  }

  /** Is any player (the host's or a guest's body here) within earshot of him? */
  private anyoneHears(pos: THREE.Vector3): boolean {
    const players = this.targeting.hostPlayers();
    if (!players || players.length === 0) {
      const me = this.w.ctx.player?.position;
      return !me || me.distanceTo(pos) <= TIAMAT_CHAT_EARSHOT;
    }
    for (const p of players) if (p.position.distanceTo(pos) <= TIAMAT_CHAT_EARSHOT) return true;
    return false;
  }

  private talkerHead(): THREE.Vector3 | null {
    if (!this.talker) return null;
    const remote = this.w.session.remotes.get(this.talker);
    return remote ? remote.eye : null;
  }

  lifecycle(kind: 'deploy' | 'recall' | 'defeat', silent: boolean): void {
    const ally = this.ally;
    if (!ally || !this.w.hosting) return;
    this.flush();
    if (kind === 'deploy') {
      this.gen++;
      this.live = true;
      this.seq = 0;
      for (const h of this.history) h.at = -Infinity;
      ally.tap.reset();
      this.w.send({ t: 'tlife', g: this.gen, op: 'dep', p: vec(ally.position), yaw: ally.yaw, hp: Math.round(ally.health), max: ally.maxHealth, ...(silent ? { s: 1 as const } : {}) });
      return;
    }
    if (!this.live) return;
    this.live = false;
    this.talker = null;
    this.w.send({ t: 'tlife', g: this.gen, op: kind === 'recall' ? 'rec' : 'dead', p: vec(ally.position), yaw: ally.yaw, hp: Math.max(0, Math.round(ally.health)), max: ally.maxHealth, ...(silent ? { s: 1 as const } : {}) });
  }

  orb(slot: number, origin: THREE.Vector3, velocity: THREE.Vector3, charged: boolean): void {
    if (!this.live) return;
    this.cue({ t: 'tcue', g: this.gen, k: 'orb', i: slot, p: vec(origin), v: vec(velocity), ...(charged ? { c: 1 as const } : {}) });
  }

  orbEnd(slot: number, at: THREE.Vector3): void {
    if (!this.live || slot < 0) return;
    this.cue({ t: 'tcue', g: this.gen, k: 'orbx', i: slot, p: vec(at) });
  }

  private carried: { wreck: Wreck; halfHeight: number } | null = null;
  /**
   * Host: players' rockets he has taken lately (ms), keyed by the shooter's lobby slot and the shooter's own round number:
   * one rocket has one outcome. The host's copy of a guest's round carries `seat << 16 | number` (weapons/watch.ts), with
   * the seat as this screen numbers that player; the wire names the slot, which every screen agrees on.
   */
  private readonly rocketsTaken = new Map<number, number>();

  /** Host: he caught or blocked the host's copy (`key`, watch.ts numbering) of a guest's rocket. */
  rocketTaken(key: number, at: THREE.Vector3): void {
    const seat = key >>> 16;
    const remote = [...this.w.session.remotes.values()].find(r => r.seat === seat);
    const slot = remote?.player.slot;
    if (slot === undefined) return;
    this.taken(slot, key & 0xffff, at, true);
  }

  /** Host: rocket `tag` of the player in `slot` has had its outcome. Told to every screen; false if it already had one. */
  private taken(slot: number, tag: number, at: THREE.Vector3, caught: boolean): boolean {
    if (!this.live) return false;
    const id = slot * 0x10000 + tag, now = performance.now();
    const was = this.rocketsTaken.get(id);
    if (was !== undefined && now - was < 5000) { this.books.rocketsLate++; return false; }
    this.rocketsTaken.set(id, now);
    if (this.rocketsTaken.size > 32) for (const [k, t] of this.rocketsTaken) if (now - t > 5000) this.rocketsTaken.delete(k);
    if (caught) this.books.rocketsCaught++;
    this.cue({ t: 'tcue', g: this.gen, k: 'rkt', i: tag, sl: slot, p: vec(at) });
    return true;
  }

  /** Host: a guest's rocket reached him on their screen. One outcome: caught (if he can), else it hits him. */
  private rocketIn(value: Extract<TiamatEvent, { t: 'tshot' }>, from: string, now: number): void {
    const ally = this.ally!;
    const tag = value.rk!;
    if (!Number.isInteger(tag) || tag <= 0 || tag > 0xffff) { this.refuseShot('shape'); return; }
    const remote = this.w.session.remotes.get(from);
    const slot = this.w.session.lobby.players.find(p => p.id === from)?.slot ?? remote?.player.slot;
    if (slot === undefined) { this.refuseShot('body'); return; }
    const was = this.rocketsTaken.get(slot * 0x10000 + tag);
    if (was !== undefined && performance.now() - was < 5000) { this.books.rocketsLate++; return; }
    // The host's copy of that rocket ends here, whatever happens next.
    const key = remote ? (remote.seat << 16) | tag : -1;
    const projs = (this.w.ctx.combat as unknown as { projectiles?: { active?: readonly { cosmetic?: boolean; tag?: number; position: THREE.Vector3 }[]; consumeProjectile?: (p: unknown) => boolean } } | undefined)?.projectiles;
    for (const p of projs?.active ?? []) if (p.cosmetic && p.tag === key) { projs!.consumeProjectile?.(p); this.books.rocketCopies++; break; }
    const from3 = remote ? remote.eye : this.origin;
    if (ally.catchRemoteRocket(from3, value.a)) {
      this.taken(slot, tag, this.origin, true);
      return;
    }
    this.taken(slot, tag, this.origin, false);
    // It hits him: the rocket's own blast on every screen, and its damage as the host player's rocket does.
    ally.tap.ctx.fx.explosion(this.origin, { kind: 'rocket', radius: 5 });
    ally.tap.ctx.audio.play('rocket_explosion', { position: this.origin, volume: 1.0 });
    const before = ally.health;
    this.dir.fromArray(value.d);
    if (this.dir.lengthSq() < 0.25) this.dir.set(0, 0, -1); else this.dir.normalize();
    const back = new THREE.Vector3().copy(this.origin).addScaledVector(this.dir, -3);
    const kind = ally.applyRemoteShot(back, this.dir, 12, value.a, value.s) ?? 'blast';
    ally.applyRemoteBlast(this.origin, 6, value.a, value.s);
    const dealt = Math.max(0, before - ally.health);
    if (dealt > 0) this.books.damageBy[from] = (this.books.damageBy[from] ?? 0) + dealt;
    this.books.shotsApplied[kind]++;
  }

  carry(wreck: Wreck, halfHeight: number): void {
    this.carried = { wreck, halfHeight };
    const wid = this.vehicles.wreckId(wreck);
    if (this.live && wid > 0) this.cue({ t: 'tcue', g: this.gen, k: 'carry', wid, hh: halfHeight });
  }

  launch(wreck: Wreck, velocity: THREE.Vector3): void { this.letGo(wreck, velocity, 'launch'); }
  drop(wreck: Wreck, velocity: THREE.Vector3): void { this.letGo(wreck, velocity, 'drop'); }

  private letGo(wreck: Wreck, velocity: THREE.Vector3, k: 'launch' | 'drop'): void {
    if (this.carried?.wreck === wreck) this.carried = null;
    const wid = this.vehicles.wreckId(wreck);
    if (this.gen > 0 && wid > 0) this.cue({ t: 'tcue', g: this.gen, k, wid, v: vec(velocity), p: vec(wreck.root.position) });
  }

  private cue(event: Extract<TiamatEvent, { t: 'tcue' }>, to?: string): void {
    this.books.cues++;
    this.w.send(event, to);
  }

  private said(line: TiamatLine, subject: TiamatSubject | null): void {
    if (line.kind.startsWith('talk_') && !this.answering) this.talker = null;
    if (this.gen <= 0 || (!this.live && line.kind !== 'death')) return;
    this.books.lines++;
    this.w.send({ t: 'tsay', g: this.gen, id: line.id, ...(subject ? { sub: subject } : {}) });
  }

  /** Host: what he recorded since the last frame goes out: loops as facts, the rest as cosmetic. */
  private flush(): void {
    const rows = this.ally?.tap.take();
    if (!rows || this.gen <= 0) return;
    let loops: unknown[] | null = null, fx: unknown[] | null = null;
    for (const row of rows) {
      const code = row[0] as number;
      if (code >= OP.loopStart && code <= OP.loopStop && code !== OP.loopPlace) (loops ??= []).push(row);
      else (fx ??= []).push(row);
    }
    if (loops) { this.books.loopRows += loops.length; this.w.send({ t: 'tloop', g: this.gen, l: loops }); }
    if (fx) { this.books.fxRows += fx.length; this.books.fxEvents++; this.w.send({ t: 'tfx', g: this.gen, l: fx }); }
  }

  update(now: number): void {
    if (this.w.hosting) this.hostFrame(now);
    else this.guestFrame(now);
  }

  private hostFrame(now: number): void {
    this.attach();
    const ally = this.ally;
    if (!ally) return;
    this.flush();
    if (!this.live || !ally.deployed || !ally.alive) return;
    if (!this.send.due(now)) return;
    ally.fillPose(this.pose);
    this.head.gen = this.gen;
    this.head.seq = this.seq = (this.seq + 1) & 0xffff;
    this.head.at = now;
    const end = encodePose(this.pose, this.head, this.view, 0);
    if (end < 0) return;
    const sent = this.w.sendSideBytes(SIDE.tiamat, this.bytes.subarray(0, end));
    this.books.posePackets += sent;
    this.books.poseBytes += (end + 3) * sent;
    const h = this.history[this.historyAt]!;
    this.historyAt = (this.historyAt + 1) % HISTORY;
    h.at = now; h.x = this.pose.x; h.y = this.pose.y; h.z = this.pose.z; h.yaw = this.pose.yaw;
  }

  /** Host: where he stood at host time `at` (ms), from the pose history; false when it does not reach back that far. */
  private stoodAt(at: number, out: { x: number; y: number; z: number; yaw: number }): boolean {
    let before: (typeof this.history)[number] | null = null, after: (typeof this.history)[number] | null = null;
    for (const h of this.history) {
      if (!Number.isFinite(h.at)) continue;
      if (h.at <= at && (!before || h.at > before.at)) before = h;
      if (h.at >= at && (!after || h.at < after.at)) after = h;
    }
    const a = before ?? after, b = after ?? before;
    if (!a || !b) return false;
    const k = b.at > a.at ? (at - a.at) / (b.at - a.at) : 0;
    out.x = a.x + (b.x - a.x) * k; out.y = a.y + (b.y - a.y) * k; out.z = a.z + (b.z - a.z) * k;
    out.yaw = a.yaw + wrap(b.yaw - a.yaw) * k;
    return true;
  }

  private refuseShot(why: string): void {
    this.books.shotsRefused[why] = (this.books.shotsRefused[why] ?? 0) + 1;
  }

  private readonly then = { x: 0, y: 0, z: 0, yaw: 0 };
  private readonly origin = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();

  /** Host: a guest's shot or blast on him, checked, moved back to where the guest saw him, and applied. */
  private shotIn(value: Extract<TiamatEvent, { t: 'tshot' }>, from: string, now: number): void {
    this.books.shotsIn++;
    const ally = this.ally;
    if (!ally || !this.live || !ally.alive || value.g !== this.gen) { this.refuseShot('gen'); return; }
    if (!this.w.validator.ally(from, value, now)) { this.refuseShot(this.w.validator.last ?? 'shape'); return; }
    if (this.w.life(from).down) { this.refuseShot('down'); return; }
    const sender = this.w.sender(from, now);
    // A blast's centre and a rocket's arrival are where they went off, not at the shooter's eye.
    const blast = typeof value.r === 'number' || value.rk !== undefined;
    if (sender && !blast && sender.eye.distanceTo(this.origin.fromArray(value.o)) > EYE_SLACK) { this.refuseShot('eye'); return; }
    this.origin.fromArray(value.o);
    this.dir.fromArray(value.d);
    if (!blast) {
      const len = this.dir.length();
      if (len < 0.5 || len > 1.5) { this.refuseShot('shape'); return; }
      this.dir.divideScalar(len);
    }
    // Where he stood when the guest saw him, at most REWIND_MS back: the shot is moved by how far he has gone since.
    const at = Math.max(now - REWIND_MS, Math.min(now, Number.isFinite(value.at) ? value.at : now));
    if (this.stoodAt(at, this.then)) {
      const turn = wrap(ally.yaw - this.then.yaw);
      const c = Math.cos(turn), s = Math.sin(turn);
      const ox = this.origin.x - this.then.x, oz = this.origin.z - this.then.z;
      this.origin.set(ally.position.x + ox * c + oz * s, this.origin.y - this.then.y + ally.position.y, ally.position.z - ox * s + oz * c);
      if (!blast) {
        const dx = this.dir.x, dz = this.dir.z;
        this.dir.set(dx * c + dz * s, this.dir.y, -dx * s + dz * c);
      }
    }
    if (value.rk !== undefined) { this.flush(); this.rocketIn(value, from, now); this.flush(); return; }
    const before = ally.health;
    this.flush();
    let kind: 'weak' | 'armour' | 'shield' | 'blast' | null;
    if (blast) {
      ally.applyRemoteBlast(this.origin, value.r!, value.a, value.s);
      kind = 'blast';
    } else {
      kind = ally.applyRemoteShot(this.origin, this.dir, Math.min(2000, Math.max(1, value.m)), value.a, value.s);
    }
    // What it did here goes to everyone but the shooter, who has drawn its own.
    const rows = ally.tap.take();
    if (rows && this.gen > 0) this.w.relay({ t: 'tfx', g: this.gen, l: rows }, from);
    const dealt = Math.max(0, before - ally.health);
    if (dealt > 0) this.books.damageBy[from] = (this.books.damageBy[from] ?? 0) + dealt;
    this.books.shotsApplied[kind ?? 'miss']++;
  }

  /** Host: a guest pressed [E] TALK. Checked (deploy, life, reach, a flood) and answered for everyone near. */
  private talkIn(value: Extract<TiamatEvent, { t: 'ttalk' }>, from: string, now: number): void {
    this.books.talkIn++;
    const refuse = (why: string): void => { this.books.talkRefused[why] = (this.books.talkRefused[why] ?? 0) + 1; };
    const ally = this.ally;
    if (!ally || !this.live || !ally.alive || value?.g !== this.gen) { refuse('gen'); return; }
    if (!Number.isSafeInteger(value.r)) { refuse('shape'); return; }
    if (now - (this.talkAt.get(from) ?? -Infinity) < TALK_GAP_MS) { refuse('flood'); return; }
    this.talkAt.set(from, now);
    if (this.w.life(from).down) { refuse('down'); return; }
    const sender = this.w.sender(from, now);
    if (!sender) { refuse('body'); return; }
    const root = sender.char.root.position;
    if (Math.hypot(root.x - ally.position.x, root.z - ally.position.z) > TALK_RANGE + TALK_SLACK) { refuse('reach'); return; }
    const previous = this.talker;
    this.talker = from;
    this.answering = true;
    let line: TiamatLine | null = null;
    try { line = ally.radio.talk.answerFor(value.o === 1, ally.position); } finally { this.answering = false; }
    if (line) this.books.talkAnswered++;
    else { this.talker = previous; refuse('busy'); }
  }

  /** Host: what a player who has just arrived needs of him: the deploy as it stands, its loops, a car in his claw. */
  catchUp(id: string): void {
    if (!this.w.hosting) return;
    this.attach();
    const ally = this.ally;
    if (!ally || this.gen <= 0) return;
    if (!this.live || !ally.deployed || !ally.alive) {
      this.w.send({ t: 'tlife', g: this.gen, op: 'rec', p: vec(ally.position), yaw: ally.yaw, hp: 0, max: ally.maxHealth, s: 1 }, id);
      return;
    }
    this.w.send({ t: 'tlife', g: this.gen, op: 'dep', p: vec(ally.position), yaw: ally.yaw, hp: Math.round(ally.health), max: ally.maxHealth, s: 1 }, id);
    const loops = ally.tap.liveLoopRows();
    if (loops.length > 0) this.w.send({ t: 'tloop', g: this.gen, l: loops }, id);
    const c = this.carried;
    if (c) {
      const wid = this.vehicles.wreckId(c.wreck);
      if (wid > 0) this.cue({ t: 'tcue', g: this.gen, k: 'carry', wid, hh: c.halfHeight }, id);
    }
  }

  lostSeat(id: string): void {
    if (this.talker === id) this.talker = null;
  }

  forgetPeer(id: string): void {
    this.talkAt.delete(id);
  }

  // ==== Guest ==========================================================================================================

  private ensurePuppet(): TiamatPuppet | null {
    if (this.puppet) return this.puppet;
    const make = this.callIns?.tiamatPuppet;
    if (typeof make !== 'function') return null;
    const puppet = make.call(this.callIns);
    puppet.radio.talk.ask = order => this.ask(order);
    puppet.onShot = (origin, dir, maxDist, amount, source) => this.shoot(origin, dir, maxDist, amount, source, undefined);
    puppet.onBlast = (center, radius, damage, source) => this.shoot(center, null, 0, damage, source, radius);
    puppet.onRocket = (tag, at, dir, damage, source) => { this.books.rocketsSent++; this.shoot(at, dir, 12, damage, source, undefined, tag); };
    this.puppet = puppet;
    return puppet;
  }

  /** Guest: a new generation is on the field (its deploy, or its first pose if that came first). */
  private open(g: number): boolean {
    if (g <= this.closedUpTo) return false;
    if (g === this.gen) return true;
    const puppet = this.ensurePuppet();
    if (!puppet) return false;
    if (this.gen) puppet.hide(true);
    this.gen = g;
    this.motion.reset();
    for (const r of this.ring) r.at = -Infinity;
    puppet.show();
    return true;
  }

  private close(g: number, op: 'rec' | 'dead', silent: boolean): void {
    this.closedUpTo = Math.max(this.closedUpTo, g);
    if (g < this.gen) return;
    const shown = this.gen === g;
    this.gen = 0;
    this.motion.reset();
    for (const r of this.ring) r.at = -Infinity;
    this.waiting.length = 0;
    this.puppet?.hide(op === 'rec');
    if (!shown || silent) return;
    const hud = this.w.ctx.hud;
    if (op === 'rec') hud?.feed?.('TIAMAT RECALLED TO ORBITAL STANDBY', '#ff8a5c');
    else hud?.feed?.('TIAMAT CHASSIS DISABLED — REDEPLOY AT BADLANDS TERMINAL', '#ff4426');
  }

  private lifeIn(value: Extract<TiamatEvent, { t: 'tlife' }>): void {
    if (!Number.isSafeInteger(value?.g) || value.g <= 0 || !validVec(value.p)) return;
    if (value.op === 'dep') {
      const fresh = value.g !== this.gen;
      if (!this.open(value.g)) return;
      const puppet = this.puppet!;
      if (fresh || !Number.isFinite(this.lastPoseAt) || this.lastPoseAt === 0) {
        puppet.position.fromArray(value.p);
        puppet.yaw = Number.isFinite(value.yaw) ? value.yaw : 0;
      }
      if (Number.isFinite(value.hp)) puppet.hp = value.hp;
      if (Number.isFinite(value.max) && value.max > 0) puppet.maxHp = value.max;
      if (!value.s) this.w.ctx.hud?.feed?.('TIAMAT DEPLOYED — COUNCIL ANNIHILATION ENGINE ONLINE', '#ff4e26');
    } else if (value.op === 'rec' || value.op === 'dead') {
      this.close(value.g, value.op, value.s === 1);
    }
  }

  private poseIn(bytes: Uint8Array, now: number): void {
    if (!decodePose(bytes, this.guestHead, this.decoded)) { this.books.posesBad++; return; }
    const g = this.guestHead.gen;
    if (g <= this.closedUpTo || g < this.gen) { this.books.posesOld++; return; }
    if (g !== this.gen && !this.open(g)) return;
    const at = this.guestHead.at;
    this.clock.observe(at, now);
    const d = this.decoded;
    if (!this.motion.push(at, d.x, d.y, d.z, d.yaw, d.vx, d.vy, d.vz)) { this.books.posesOld++; return; }
    this.books.posesIn++;
    // Kept by host time, oldest first: the oldest slot is reused.
    let slot = this.ring[0]!;
    for (const r of this.ring) if (r.at < slot.at) slot = r;
    if (slot.at >= at) return;
    slot.at = at;
    copyPoseState(d, slot.s);
    this.lastPoseAt = now;
  }

  private fxIn(value: Extract<TiamatEvent, { t: 'tfx' | 'tloop' }>): void {
    if (!this.puppet || value?.g !== this.gen || this.gen <= 0) return;
    this.books.fxPlayed++;
    this.puppet.ops.play(value.l, performance.now() / 1000);
  }

  private cueIn(value: Extract<TiamatEvent, { t: 'tcue' }>, now: number): void {
    if (value?.g !== this.gen || this.gen <= 0 || !this.puppet) return;
    this.applyCue(value, now);
  }

  private applyCue(value: Extract<TiamatEvent, { t: 'tcue' }>, now: number): void {
    const puppet = this.puppet;
    if (!puppet) return;
    const p = validVec(value.p) ? new THREE.Vector3(...value.p) : null;
    const v = validVec(value.v) ? new THREE.Vector3(...value.v) : null;
    if (value.k === 'orb') {
      if (p && v && Number.isInteger(value.i)) puppet.orb(value.i!, p, v, value.c === 1);
      return;
    }
    if (value.k === 'orbx') {
      if (Number.isInteger(value.i)) puppet.orbEnd(value.i!, p);
      return;
    }
    if (value.k === 'rkt') {
      // He took a player's rocket: the shooter's own (still flying here) and every copy of it go, with no blast.
      const projs = (this.w.ctx.combat as unknown as { projectiles?: { active?: readonly { tag?: number; position: THREE.Vector3; live?: boolean }[]; consumeProjectile?: (p: unknown) => boolean } } | undefined)?.projectiles;
      const list = projs?.active ?? [];
      if (!Number.isInteger(value.i) || !Number.isInteger(value.sl)) return;
      // Mine (my own rocket, by my own number), or a friend's copy (numbered by that friend's seat on this screen).
      const mine = this.w.session.lobby.me?.slot === value.sl;
      const owner = mine ? null : [...this.w.session.remotes.values()].find(r => r.player.slot === value.sl);
      if (!mine && !owner) return;
      const key = mine ? value.i! : (owner!.seat << 16) | value.i!;
      for (let i = list.length - 1; i >= 0; i--) {
        const r = list[i]! as { tag?: number; cosmetic?: boolean };
        if (r.tag === key && (r.cosmetic === true) !== mine && projs!.consumeProjectile?.(r)) this.books.rocketsRetired++;
      }
      return;
    }
    if (!Number.isSafeInteger(value.wid)) return;
    const wreck = this.vehicles.guestWreck(value.wid!);
    if (!wreck) {
      // The wreck's own news (vehicles.ts) is on its way: wait a moment for it.
      if (this.waiting.length < 8) this.waiting.push({ at: now, event: value });
      return;
    }
    if (value.k === 'carry') puppet.carry(wreck, Number.isFinite(value.hh) ? Math.max(0.5, Math.min(2, value.hh!)) : 0.95);
    else if (v) {
      if (value.k === 'launch' && p) wreck.setCarriedPose(p, wreck.root.quaternion);
      puppet.release(wreck, v, value.k === 'launch');
    }
  }

  private sayIn(value: Extract<TiamatEvent, { t: 'tsay' }>): void {
    if (value?.g !== this.gen || this.gen <= 0) return;
    const puppet = this.puppet;
    const line = typeof value.id === 'string' ? LINES.get(value.id) : undefined;
    if (!puppet || !line) return;
    const sub = typeof value.sub === 'string' && SUBJECTS.has(value.sub) ? value.sub as TiamatSubject : null;
    this.books.linesSaid++;
    puppet.radio.sayLine(line, puppet.position, sub);
  }

  private ask(order: boolean): void {
    if (this.gen <= 0) return;
    this.books.talkSent++;
    this.w.send({ t: 'ttalk', g: this.gen, r: ++this.talkSerial, ...(order ? { o: 1 as const } : {}) });
  }

  private shoot(origin: THREE.Vector3, dir: THREE.Vector3 | null, maxDist: number, amount: number, source: string, radius: number | undefined, rocket?: number): void {
    if (this.gen <= 0) return;
    this.books.shotsSent++;
    this.w.send({
      t: 'tshot', g: this.gen, n: ++this.shotSerial, at: Math.round(this.motion.playhead),
      o: vec(origin), d: dir ? [Math.round(dir.x * 1e4) / 1e4, Math.round(dir.y * 1e4) / 1e4, Math.round(dir.z * 1e4) / 1e4] : [0, 1, 0],
      m: Math.round(Math.min(2000, maxDist)), a: Math.round(amount * 10) / 10, s: source.slice(0, 64),
      ...(radius !== undefined ? { r: Math.round(radius * 100) / 100 } : {}),
      ...(rocket !== undefined ? { rk: rocket } : {}),
    });
  }

  private guestFrame(now: number): void {
    const puppet = this.puppet;
    if (!puppet) return;
    const dtMs = this.lastFrame ? Math.min(250, now - this.lastFrame) : 16;
    this.lastFrame = now;
    const dt = this.w.ctx.time.dt;
    puppet.update(dt, now / 1000);
    if (this.waiting.length > 0) {
      const due = this.waiting.splice(0);
      for (const item of due) if (now - item.at < CUE_WAIT_MS && item.event.g === this.gen) this.applyCue(item.event, item.at);
    }
    if (this.gen <= 0 || !puppet.shown || this.clock.empty) return;
    this.motion.advance(dtMs, this.clock.now(now), this.clock.jitter, this.sample);
    if (this.sample.mode === 2) return;
    const playhead = this.motion.playhead;
    let a: (typeof this.ring)[number] | null = null, b: (typeof this.ring)[number] | null = null;
    for (const r of this.ring) {
      if (!Number.isFinite(r.at)) continue;
      if (r.at <= playhead && (!a || r.at > a.at)) a = r;
      if (r.at > playhead && (!b || r.at < b.at)) b = r;
    }
    const from = a ?? b;
    if (!from) return;
    if (a && b) blendPose(a.s, b.s, (playhead - a.at) / Math.max(1, b.at - a.at), this.drawn);
    else copyPoseState(from.s, this.drawn);
    this.drawn.x = this.sample.x; this.drawn.y = this.sample.y; this.drawn.z = this.sample.z; this.drawn.yaw = this.sample.yaw;
    puppet.present(this.drawn, dt);
  }

  dispose(): void {
    if (tiamatBuilt.hook) tiamatBuilt.hook = null;
    this.detach();
    this.puppet?.hide(true);
    this.puppet = null;
  }
}
