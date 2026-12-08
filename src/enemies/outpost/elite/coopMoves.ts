/**
 * OWNER: the CO-OP builder. A co-op guest's copy of an Advisor plays the move the host says he is in (adv/moves.ts): the
 * same clip, the same sounds, dust, glints, sidearm and smoke canister at the same moments, on this screen's own clock.
 * Where he is comes with the snapshots; what he hits, shoots and where the smoke blooms are the host's.
 */
import * as THREE from 'three';
import type { MoveClip, MoveOpts } from '../../../characters/animation/moveClip';
import { HumanoidBone as H } from '../../../characters/rig';
import type { Ctx } from '../../../core/contracts';
import type { Enemy } from '../../Enemy';
import { Canisters } from './adv/canister';
import {
  DIVE_CLIP, KICK_CLIP, KICK_WHIFF_CLIP, LAND_CLIP, LEAP_CLIP, PATCH_CLIP, ROLL_CLIP, SLIP_CLIP, SMOKE_CLIP, VAULT_CLIP,
} from './adv/clips';
import { hideSidearm, sidearmOf } from './adv/moves';
import { DIVE, DODGE, KICK, LEAP, PATCH, SMOKE, VAULT } from './adv/numbers';
import { MOVE_KINDS, type MoveView } from './coop';

const RED = 0xff2414;
/** The most moves one screen runs at once. */
const MOST = 16;
/** A move whose end the host never told of is given up this long after it should have been over. */
const OVERDUE = 0.8;

const _at = new THREE.Vector3();
const _dir = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);

interface Animated {
  playMove?(clip: MoveClip, opts?: MoveOpts): void;
  endMove?(seconds?: number): void;
  syncMove?(t: number): void;
  resetFeet?(): void;
  setPosture?(name: 'stand'): void;
  play(action: 'shoot', speed?: number): number;
}

const animOf = (e: Enemy): Animated => e.char.anim as unknown as Animated;

export interface MoveEyes {
  /** What this man looks and aims at on this screen: the player he is after. False when unknown. */
  chest(uid: number, out: THREE.Vector3): boolean;
  /** Another man's copy. */
  enemy(uid: number): Enemy | undefined;
  glint(at: THREE.Vector3, color: number, size: number, seconds: number, follow?: THREE.Object3D | null): void;
}

interface GuestMove {
  uid: number;
  enemy: Enemy;
  view: MoveView;
  t: number;
  /** Effects already played, by bit; dive shots fired; next flare of the kick's tell. */
  done: number;
  shots: number;
  flareAt: number;
  readonly aim: THREE.Vector3;
  readonly anchors: { hand: THREE.Vector3; neck: THREE.Vector3 };
}

const copyView = (v: MoveView): MoveView => ({ ...v, to: v.to.clone(), hand: v.hand.clone() });

export class EliteMoves {
  private readonly map = new Map<number, GuestMove>();
  readonly cans: Canisters;
  /** For the proofs: moves begun by kind, and kicks seen to land. */
  readonly seen: Record<string, number> = {};

  constructor(private readonly ctx: Ctx, private readonly eyes: MoveEyes) {
    this.cans = new Canisters(() => this.ctx);
  }

  busy(uid: number): boolean {
    return this.map.has(uid);
  }

  current(uid: number): string {
    return this.map.get(uid)?.view.k ?? 'none';
  }

  /** Seconds into the move this copy is playing, for the proofs. -1 for none. */
  time(uid: number): number {
    return this.map.get(uid)?.t ?? -1;
  }

  /** The host's word: this copy is `view.t` seconds into `view.k`; or the same move with news of it. */
  set(enemy: Enemy, view: MoveView): void {
    const old = this.map.get(enemy.uid);
    // The same kind still running is the same move with news of it: between two moves the host says the first is over.
    if (old && old.view.k === view.k && Math.abs(old.t - view.t) < 0.8) {
      this.news(old, view);
      return;
    }
    if (old) this.finish(old, true);
    if (view.k === 'none' || !MOVE_KINDS.includes(view.k) || !enemy.alive || this.map.size >= MOST) return;
    const m: GuestMove = {
      // Landed or missed is news (`news`), played once whenever it arrives.
      uid: enemy.uid, enemy, view: { ...copyView(view), hit: false, whiff: false }, t: Math.max(0, view.t), done: 0, shots: 0, flareAt: 0,
      aim: new THREE.Vector3(), anchors: { hand: view.hand.clone(), neck: new THREE.Vector3() },
    };
    this.map.set(enemy.uid, m);
    this.seen[view.k] = (this.seen[view.k] ?? 0) + 1;
    // His own animation takes the body for the move: muscles cannot fly.
    if (enemy.physical) {
      this.ctx.gore.giveBack?.(enemy.char);
      enemy.physical = false;
      enemy.bodyStrength = 1;
    }
    if (enemy.eliteBody) enemy.eliteBody.scripted = true;
    (enemy.char.anim as unknown as { cancelReload?(): void }).cancelReload?.();
    animOf(enemy).setPosture?.('stand');
    this.look(m);
    this.play(m, this.clipOf(m), this.optsOf(m));
    if (m.t < 0.2) this.start(m);
    this.news(m, view);
  }

  /** The host says the move is over (by its end, or knocked out of it). */
  end(uid: number): void {
    const m = this.map.get(uid);
    if (m) this.finish(m, m.t < this.length(m) - 0.15);
  }

  private clipOf(m: GuestMove): MoveClip {
    switch (m.view.k) {
      case 'kick': return KICK_CLIP;
      case 'dive': return DIVE_CLIP;
      case 'vault': return VAULT_CLIP;
      case 'leap': return LEAP_CLIP;
      case 'smoke': return SMOKE_CLIP;
      case 'roll': return ROLL_CLIP;
      case 'slip': return SLIP_CLIP;
      default: return PATCH_CLIP;
    }
  }

  private optsOf(m: GuestMove): MoveOpts {
    const v = m.view;
    const o: MoveOpts = { target: m.aim };
    if (v.mirror) o.mirror = true;
    if (v.k === 'vault') {
      o.anchors = m.anchors;
      o.lift = v.lift;
    } else if (v.k === 'patch') o.anchors = m.anchors;
    else if (v.k === 'dive') o.leftSocket = sidearmOf(this.ctx, m.enemy.char)?.rot ?? null;
    return o;
  }

  private play(m: GuestMove, clip: MoveClip, opts: MoveOpts): void {
    animOf(m.enemy).playMove?.(clip, opts);
    animOf(m.enemy).syncMove?.(this.clock(m));
  }

  /** The leap's keys run 0 to 1 over its flight. */
  private clock(m: GuestMove): number {
    if (m.view.k !== 'leap') return m.t;
    return m.t >= m.view.flight ? m.t - m.view.flight : m.view.flight > 0 ? m.t / m.view.flight : 1;
  }

  private length(m: GuestMove): number {
    switch (m.view.k) {
      case 'kick': return KICK.end + (m.view.whiff ? KICK.whiffExtra : 0);
      case 'dive': return DIVE.end;
      case 'vault': return VAULT.seconds;
      case 'leap': return m.view.flight + LEAP.land;
      case 'smoke': return SMOKE.end;
      case 'roll': return DODGE.rollSeconds;
      case 'slip': return DODGE.slipSeconds;
      default: return PATCH.seconds;
    }
  }

  /** What he looks at and reaches for this frame. */
  private look(m: GuestMove): void {
    const patient = m.view.k === 'patch' ? this.eyes.enemy(m.view.other) : undefined;
    if (patient) {
      const neck = patient.char.bones[H.neck];
      if (neck) neck.getWorldPosition(m.anchors.neck);
      else m.anchors.neck.copy(patient.center);
      const head = patient.char.bones[H.head];
      if (head && m.t < 1.04) head.getWorldPosition(m.aim);
      else if (!this.eyes.chest(m.uid, m.aim)) m.aim.copy(patient.center);
    } else if (!this.eyes.chest(m.uid, m.aim)) m.aim.copy(this.ctx.player.position);
  }

  /** One sound or puff, once. */
  private once(m: GuestMove, bit: number): boolean {
    if ((m.done & bit) !== 0) return false;
    m.done |= bit;
    return true;
  }

  private sound(id: string, at: THREE.Vector3, volume: number, pitch = 1): void {
    this.ctx.audio.play(id, { position: at, volume, pitch });
  }

  /** The tells: what is heard as each move begins. */
  private start(m: GuestMove): void {
    const e = m.enemy;
    switch (m.view.k) {
      case 'kick':
        this.sound('autocannon_zoom', e.center, 0.85, 2.1);
        this.sound('steam_burst', e.center, 0.4, 2);
        break;
      case 'dive':
        this.sound('steam_burst', e.center, 0.5, 1.7);
        this.sound('gear_rustle', e.center, 0.8, 1.2);
        break;
      case 'vault':
        this.sound('footstep_metal', m.anchors.hand, 0.9, 0.75);
        this.sound('gear_rustle', e.center, 0.7, 1.3);
        break;
      case 'leap':
        this.sound('steam_burst', e.center, 0.35, 2.2);
        this.sound('footstep_metal', e.position, 1, 0.7);
        break;
      case 'smoke':
        this.sound('grenade_throw', e.center, 0.8, 1.2);
        break;
      case 'roll':
      case 'slip':
        this.sound('steam_burst', e.center, 0.28, 2.6);
        this.sound('gear_rustle', e.center, 0.9, m.view.k === 'roll' ? 1 : 1.5);
        break;
      default:
        break;
    }
  }

  /** News of a move already running: the kick landed, or missed. */
  private news(m: GuestMove, view: MoveView): void {
    if (m.view.k !== 'kick') return;
    const e = m.enemy;
    if (view.hit && !m.view.hit) {
      m.view.hit = true;
      this.seen.kickHit = (this.seen.kickHit ?? 0) + 1;
      this.sound('kick_impact', e.center, 1);
      const me = this.ctx.player.position;
      if (Math.hypot(me.x - e.position.x, me.z - e.position.z) < 2.6) this.ctx.camera.addTrauma(0.6);
    }
    if (view.whiff && !m.view.whiff) {
      m.view.whiff = true;
      this.play(m, KICK_WHIFF_CLIP, { target: m.aim });
    }
  }

  /** Every frame: each move runs along. */
  tick(dt: number): void {
    this.cans.update(dt);
    for (const m of this.map.values()) {
      const e = m.enemy;
      if (!e.alive || e.uid !== m.uid || e.downed || m.t > this.length(m) + OVERDUE) {
        this.finish(m, true);
        continue;
      }
      animOf(e).syncMove?.(this.clock(m));
      m.t += dt;
      this.look(m);
      this.effects(m);
    }
  }

  private effects(m: GuestMove): void {
    const e = m.enemy;
    const t = m.t;
    const { fx } = this.ctx;
    _dir.set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
    switch (m.view.k) {
      case 'kick': {
        // The tell: the visor flares while he winds up. A dash now is a miss.
        if (t < KICK.tell && t >= m.flareAt) {
          m.flareAt = t + 0.11;
          const head = e.char.bones[H.head] ?? null;
          if (head) {
            head.getWorldPosition(_at);
            this.eyes.glint(_at, RED, 0.3 + t * 0.7, 0.13, head);
          }
        }
        if (t >= KICK.takeoff && this.once(m, 1)) {
          this.sound('kick_swing', e.center, 1, 0.72);
          fx.dust(e.position, _dir, 0.45);
        }
        if (t >= KICK.land && this.once(m, 2)) {
          this.sound('body_thud', e.position, 0.55, 1.35);
          fx.dust(e.position, _dir, 0.55);
        }
        break;
      }
      case 'dive': {
        if (t >= DIVE.touch && this.once(m, 1)) {
          this.sound('body_thud', e.position, 0.6, 1.2);
          this.sound('gear_rustle', e.position, 1, 0.9);
          fx.dust(e.position, DOWN, 0.2);
        }
        // The shots' flashes and rounds come from the host; their reports are made here.
        while (m.shots < DIVE.shots && t >= DIVE.first + m.shots * DIVE.gap) {
          const left = m.shots++ % 2 === 1;
          this.sound(left ? 'enemy_pistol' : 'enemy_smg', e.center, 0.6, left ? 1.2 : 1.35);
          animOf(e).play('shoot', 1.6);
        }
        const pistol = sidearmOf(this.ctx, e.char);
        if (pistol) pistol.mesh.visible = t > 0.14 && t < DIVE.touch + 0.06 && !e.char.severed.has('forearmL') && !e.char.severed.has('armL') && !e.char.severed.has('handL');
        break;
      }
      case 'vault':
        if (t / VAULT.seconds >= 0.78 && this.once(m, 1)) {
          this.sound('footstep_metal', e.position, 0.8, 0.9);
          fx.dust(e.position, _dir, 0.6);
        }
        break;
      case 'leap':
        if (t >= m.view.flight && this.once(m, 1)) {
          this.play(m, LAND_CLIP, { target: m.aim });
          this.sound('body_thud', e.position, 0.5, 1.45);
          this.sound('footstep_metal', e.position, 0.9, 0.8);
          fx.dust(e.position, DOWN, 0.6);
        }
        break;
      case 'smoke':
        if (t >= 0.16 && t < SMOKE.release) this.cans.take(e);
        else if (t >= SMOKE.release) this.cans.throw(e, m.view.to);
        if (t >= SMOKE.pop && this.once(m, 1)) this.sound('impact_metal', m.view.to, 0.6, 1.7);
        break;
      case 'roll':
        if (t / DODGE.rollSeconds > 0.3 && this.once(m, 1)) {
          fx.dust(e.position, DOWN, 0.18);
          this.sound('body_thud', e.position, 0.3, 1.6);
        }
        break;
      case 'patch':
        if (t >= 0.44 && this.once(m, 1)) {
          this.sound('steam_burst', m.anchors.neck, 0.3, 2.9);
          this.eyes.glint(m.anchors.neck, RED, 0.2, 0.4);
        }
        if (t >= 1.04 && this.once(m, 2)) this.sound('steam_burst', m.anchors.neck, 0.2, 3.2);
        break;
      default:
        break;
    }
  }

  private finish(m: GuestMove, cut: boolean): void {
    this.map.delete(m.uid);
    const e = m.enemy;
    // The body is another man's by now: leave it alone.
    if (e.uid !== m.uid || !e.char) return;
    hideSidearm(e.char);
    this.cans.drop(e);
    if (cut) animOf(e).endMove?.(0.12);
    if (e.eliteBody) e.eliteBody.scripted = false;
    // His gait's feet go back under him: they were left wherever the move began.
    if (e.alive && !e.downed) animOf(e).resetFeet?.();
  }

  dispose(): void {
    for (const m of [...this.map.values()]) this.finish(m, true);
    this.cans.reset();
  }
}
