/**
 * What a swing draws in the air: its crescents, rings, dash streaks and the slam of a cleave. `Melee` draws them through
 * this, and in co-op each is also told to the other players (`melee:fx`, sent by net/world/remoteFire.ts), who draw the same
 * thing in the same place: a slash is laid out in the world round the swinger, so from outside it is at their blade.
 */
import * as THREE from 'three';
import type { Ctx, SlashKind } from '../../core/contracts';
import type { KickMove, MeleeFx } from '../../core/gameplay';

const _back = new THREE.Vector3();

/** The sparks of a guard's cut, back toward where the shot came from, and optionally its two halves flying on (fx/recipes/halves.ts). */
export function deflectFx(ctx: Ctx, at: THREE.Vector3, incoming: THREE.Vector3, parry: boolean, halves = true): void {
  ctx.fx.sparks(at, _back.copy(incoming).negate(), parry ? 24 : 10, 0xfff2cc);
  if (halves) ctx.fx.bulletHalves?.(at, incoming, parry);
}

/** The kickBurst event's y selects the effect for both the kicker and spectators. */
const KICK_FX = { burst: 0, flyingKnee: 1, spinningBackKick: 2 } as const;

export function kickBurstFx(ctx: Ctx, point: THREE.Vector3, dir: THREE.Vector3, speed: number, kind: number): void {
  // The heel launches straight down the sightline. Keep the pressure wave but leave the centre clear.
  const dust = kind !== KICK_FX.spinningBackKick;
  ctx.fx.kickBurst?.(point, dir, speed, dust);
  if (kind === KICK_FX.flyingKnee || kind === KICK_FX.spinningBackKick) ctx.fx.kneeBoom?.(point, dust);
}

export class MeleeShow {
  /** Reused: read at once by whoever listens. */
  private readonly told: MeleeFx = { kind: 'slash', a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), x: 0, y: 0, look: 'light' };

  constructor(private readonly ctx: Ctx) {}

  slash(center: THREE.Vector3, normal: THREE.Vector3, start: THREE.Vector3, arc: number, radius: number, kind: SlashKind, bloodAt?: number): number {
    const handle = this.ctx.fx.slash(center, normal, start, arc, radius, kind, bloodAt) ?? 0;
    this.tell('slash', center, normal, start, arc, radius, kind);
    return handle;
  }

  thrust(position: THREE.Vector3, dir: THREE.Vector3, radius: number): void {
    this.ctx.fx.thrust?.(position, dir, radius);
    this.tell('thrust', position, dir, null, radius, 0, '');
  }

  ring(position: THREE.Vector3, dir: THREE.Vector3, color: number, size: number): void {
    this.ctx.fx.ring(position, dir, color, size);
    this.tell('ring', position, dir, null, color, size, 'light');
  }

  dashStreaks(position: THREE.Vector3, dir: THREE.Vector3): void {
    this.ctx.fx.dashStreaks(position, dir);
    this.tell('streaks', position, dir, null, 0, 0, 'light');
  }

  /** The cleave going into the floor at `position`, the blade lying `along`. */
  slam(position: THREE.Vector3, impact: number, along: THREE.Vector3): void {
    this.ctx.fx.slam(position, impact);
    this.tell('slam', position, along, null, impact, 0, 'light');
  }

  /**
   * The katana's guard cut a shot at `at` (melee/deflect.ts), the shot going `incoming`: sparks and (when sliced rather
   * than ricocheted) the shot's two halves there, and the block's or the parry's ring of steel. The swinger hears it in
   * their own head; the others hear it from the cut point, with the same sparks/halves (weapons/watch.ts).
   */
  deflect(at: THREE.Vector3, incoming: THREE.Vector3, parry: boolean, ricochet = false): void {
    const { audio } = this.ctx;
    const claymore = this.ctx.weapons?.current === 'greatsword';
    const sound = claymore ? 'claymore_parry' : parry ? 'katana_deflect_parry' : 'katana_deflect_block';
    deflectFx(this.ctx, at, incoming, parry, !ricochet);
    audio.play(sound, { pitchJitter: 0.05 });
    this.tell('deflect', at, incoming, null, parry ? 1 : 0, ricochet ? 1 : 0, sound);
  }

  /** Another sword held on this one: a dull knock and a few cold sparks, nothing like a parry's gold. */
  knock(at: THREE.Vector3, incoming: THREE.Vector3): void {
    const { audio, fx } = this.ctx;
    fx.sparks(at, _back.copy(incoming).negate(), 8, 0x8fa6c4);
    audio.play('katana_deflect_block', { volume: 0.7, pitch: 0.78, pitchJitter: 0.05 });
    // Under nought is steel on steel: no round was cut and none flew off.
    this.tell('deflect', at, incoming, null, -1, 1, 'katana_deflect_block');
  }

  /** Tells co-op teammates about a ricochet or parry tracer leaving the cut point `from` to `to`. */
  ricochet(from: THREE.Vector3, to: THREE.Vector3): void {
    this.tell('ricochet', from, to, null, 0, 0, '');
  }

  /**
   * A stab killed a body and holds it on the blade (melee/stabSink.ts StabHold): the wound at `at`, the blade's line `line`,
   * `cap` seconds at most (the stab's 0.5, the flurry's to its last stab). The others hold the dead body on that line on their
   * screen until the `pull`.
   */
  held(at: THREE.Vector3, line: THREE.Vector3, cap: number): void {
    this.tell('hold', at, line, null, cap, 0, '');
  }

  /**
   * The stab's blade comes out of a body at `at`, back along `back`: the others see the blood jet and hear the tear from the
   * wound, and a body they hold comes off the blade (`y` = 1: it was a kill). The swinger drew theirs (Melee.pullOut).
   */
  pull(at: THREE.Vector3, back: THREE.Vector3, killed: boolean): void {
    this.tell('pull', at, back, null, 0, killed ? 1 : 0, '');
  }

  /**
   * One of the flurry's stabs into the dead body it holds, or a secondary arm/torso crossing hole on living enemy `uid`, at
   * `at` along `dir`, for `damage`, into bone `bone`: the others' copy of that body takes the same hole there
   * (melee/stabSink.ts `stabLivingAt` / `stabCorpseAt`).
   */
  stab(at: THREE.Vector3, dir: THREE.Vector3, damage: number, bone: number, uid = 0): void {
    this.tell('stab', at, dir, null, damage, bone, '', uid > 0 ? uid : undefined);
  }

  /**
   * A sound of the swing that the swinger hears in their own head: the others hear it from the swinger, or from `at` when
   * it is given (the flying slash striking a body far off; `y` = 1 tells them so).
   */
  sound(id: string, pitch = 1, at?: THREE.Vector3): void {
    this.tell('sound', at ?? this.ctx.player.eye, null, null, pitch, at ? 1 : 0, id);
  }

  /**
   * A kick that may have thrown the dead (kicks-and-parkour 3.10): the others punt their own dead with the same numbers
   * and hear the kick from the kicker. `move` is the KickMove.
   */
  kick(origin: THREE.Vector3, dir: THREE.Vector3, impulse: number, range: number, move: string): void {
    this.tell('kick', origin, dir, null, impulse, range, move);
  }

  kickBurst(point: THREE.Vector3, dir: THREE.Vector3, speed: number, move: KickMove): void {
    const kind = move === 'flyingKnee' || move === 'spinningBackKick' ? KICK_FX[move] : KICK_FX.burst;
    kickBurstFx(this.ctx, point, dir, speed, kind);
    this.tell('kickBurst', point, dir, null, speed, kind, 'light');
  }

  private tell(kind: MeleeFx['kind'], a: THREE.Vector3, b: THREE.Vector3 | null, c: THREE.Vector3 | null, x: number, y: number, look: string, uid?: number): void {
    if (!this.ctx.coop) return;
    const t = this.told;
    t.kind = kind;
    t.a.copy(a);
    if (b) t.b.copy(b);
    else t.b.set(0, 1, 0);
    if (c) t.c.copy(c);
    else t.c.set(0, 0, 0);
    t.x = x;
    t.y = y;
    t.look = look;
    t.uid = uid;
    this.ctx.events.emit('melee:fx', t);
  }
}
