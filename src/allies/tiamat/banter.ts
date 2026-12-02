/**
 * TIAMAT's running commentary (`TiamatBanter`): what he says about what goes on around him, as opposed to what he does
 * (controller.ts barks those). Driven by `TiamatRadio.update(dt, origin)` every frame while he is deployed and alive.
 *
 * Sources:
 *   - A scan every `SCAN_EVERY` s of everything hostile near him (subjects.ts): the first time in a while he sees a kind
 *     of unit he names it (`spot`, per subject, aircraft first); cowering soldiers (`cower`); whether a fight is on.
 *   - Game events: broken / surrendered / executed enemies near him, the player's multi-kills, the player going down,
 *     boarding a ride, the player's call-ins (and ones that land on him), aircraft going down, the player killing a
 *     vehicle he wanted, waves starting and clearing.
 *   - Quiet: a `lull` when a fight has ended, `idle` musings when nothing has happened for a long while.
 *
 * All of it goes through `radio.bark` at banter priority (1), so the radio's gap, per-kind cooldowns and the behaviour
 * side's barks always win. An event line he could not say at once is kept for `WISH_LIFE` s and tried again.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import type { TiamatLineKind, TiamatSubject } from './lines';
import type { TiamatRadio } from './radio';
import { forEachTiamatSeen, tiamatIsAircraft, tiamatSubjectOfDrive, tiamatSubjectOfVehicleKind } from './subjects';

/** Seconds between scans of what is around him. */
export const SCAN_EVERY = 0.5;
/** Seconds after deploying before he comments on anything (his entrance line plays first). */
export const BANTER_AFTER_DEPLOY = 6;
/** Seconds an event line may wait for its turn. */
const WISH_LIFE = 3;
/** Seconds before he names the same kind of unit again. */
const SPOT_MEMORY = 50;
const SPOT_MEMORY_RIFLEMAN = 80;
/** Metres he looks for each kind of thing. */
const SEE_INFANTRY = 45;
const SEE_SNIPER = 90;
const SEE_VEHICLE = 75;
const SEE_AIRCRAFT = 160;
/** Metres for things that happen "near him". */
const NEAR = 35;
/** A fight is on while something hostile is this close. */
const FIGHT_RANGE = 60;
/** Kills by the player inside this window count as one multi-kill. */
const MULTI_WINDOW = 2.5;
const MULTI_COUNT = 3;
/** A call-in landing this close to him is one that nearly hit him. */
const CALLIN_CLOSE = 22;
/** Fight over for this long, and him quiet for LULL_QUIET: he complains. */
const LULL_AFTER = 18;
const LULL_QUIET = 10;
/** Nothing at all for this long: he muses. */
const IDLE_AFTER = 40;
const IDLE_QUIET = 25;

/** Who he names first when several kinds show up together. */
export const SPOT_RANK: Readonly<Record<TiamatSubject, number>> = {
  heli: 10,
  jet: 10,
  juggernaut: 8,
  tank: 7,
  rocketeer: 6,
  sniper: 5,
  gunner: 4,
  truck: 4,
  drone: 3,
  car: 3,
  shotgunner: 2,
  rifleman: 1,
  player: 0,
};

function seeRange(s: TiamatSubject): number {
  if (tiamatIsAircraft(s)) return SEE_AIRCRAFT;
  if (s === 'sniper') return SEE_SNIPER;
  if (s === 'tank' || s === 'truck' || s === 'car') return SEE_VEHICLE;
  return SEE_INFANTRY;
}

/** Fixed-size ring of event times, no allocation. */
class TimeRing {
  private readonly t: Float64Array;
  private i = 0;
  constructor(size: number) {
    this.t = new Float64Array(size).fill(-1e9);
  }
  push(now: number): void {
    this.t[this.i] = now;
    this.i = (this.i + 1) % this.t.length;
  }
  countSince(since: number): number {
    let n = 0;
    for (let k = 0; k < this.t.length; k++) if (this.t[k]! >= since) n++;
    return n;
  }
  clear(): void {
    this.t.fill(-1e9);
  }
}

interface Wish {
  kind: TiamatLineKind;
  subject: TiamatSubject | null;
  age: number;
}

interface CowerLike {
  readonly corner?: string;
  readonly e?: { readonly alive?: boolean; readonly position?: THREE.Vector3 };
}

const _seenBest = { subject: null as TiamatSubject | null, rank: -1 };

export class TiamatBanter {
  private readonly offs: (() => void)[] = [];
  /** His position, last frame. */
  private readonly at = new THREE.Vector3();
  private has = false;
  private clock = 0;
  private scanClock = 0;
  private readonly spotWait = new Map<TiamatSubject, number>();
  /** Clock time a fight was last on near him. */
  private lastFightAt = -1e9;
  /** Clock time anything at all happened (fight, kill, event). */
  private lastEventAt = 0;
  private lullSaid = true;
  private hostilesNear = 0;
  private readonly playerKills = new TimeRing(8);
  private readonly hisKills = new TimeRing(24);
  private lastMultiAt = -1e9;
  private wasDowned = false;
  private wish: Wish | null = null;

  constructor(private readonly ctx: Ctx, private readonly radio: TiamatRadio) {
    const ev = ctx.events as unknown as { on?: Ctx['events']['on'] } | undefined;
    if (typeof ev?.on === 'function') this.listen();
    radio.onSaid((line, subject) => {
      // What the behaviour side already said counts: no naming a helicopter he has just screamed at.
      if (subject && (line.kind === 'aircraft_spotted' || line.kind === 'grudge' || line.kind === 'spot')) {
        this.spotWait.set(subject, subject === 'rifleman' ? SPOT_MEMORY_RIFLEMAN : SPOT_MEMORY);
      }
    });
  }

  /** True while there is a fight near him (something hostile close, or a kill near him a moment ago). */
  get fighting(): boolean {
    return this.clock - this.lastFightAt < 3 || this.hostilesNear > 0;
  }

  /** His kills in the last 20 s. */
  get recentKills(): number {
    return this.hisKills.countSince(this.clock - 20);
  }

  private near(p: THREE.Vector3 | null | undefined, range: number): boolean {
    return this.has && !!p && p.distanceToSquared(this.at) <= range * range;
  }

  private playerNear(range: number): boolean {
    return this.near(this.ctx.player?.position, range);
  }

  private listen(): void {
    const on = this.ctx.events.on.bind(this.ctx.events);
    this.offs.push(
      on('enemy:killed', k => {
        const src = k.damage?.source ?? '';
        const p = k.enemy?.position;
        if (this.near(p, FIGHT_RANGE)) {
          this.lastFightAt = this.clock;
          this.lastEventAt = this.clock;
        }
        if (src.startsWith('ally_tiamat')) {
          this.hisKills.push(this.clock);
          return;
        }
        if (src.startsWith('ally') || src.startsWith('enemy')) return;
        // The player's (or a teammate's) kill.
        this.playerKills.push(this.clock);
        if (
          this.clock - this.lastMultiAt > MULTI_WINDOW
          && this.playerKills.countSince(this.clock - MULTI_WINDOW) >= MULTI_COUNT
          && this.playerNear(70)
        ) {
          this.lastMultiAt = this.clock;
          this.want('player_multikill', null);
        }
      }),
      on('enemy:broken', b => {
        if (b.fate === 'flee' && this.near(b.enemy?.position, NEAR)) this.want('flee', null);
      }),
      on('enemy:surrendered', s => {
        if (this.near(s.enemy?.position, NEAR)) this.want('surrender', null);
      }),
      on('enemy:executed', x => {
        if (this.near(x.kill?.enemy?.position, 45)) this.want('execute', null);
      }),
      on('player:died', () => {
        if (this.playerNear(80)) this.want('player_down', null);
      }),
      on('vehicle:boarded', b => {
        if (!this.playerNear(90)) return;
        if (b.id === 'frame') this.want('player_frame', null);
        else this.want('player_vehicle', tiamatSubjectOfDrive(b.id));
      }),
      on('callin:used', c => this.onCallIn(c.id, c.position)),
      on('callin:teammate', c => this.onCallIn(c.id, c.position)),
      on('vehicle:destroyed', v => {
        const subject = tiamatSubjectOfVehicleKind(v.kind);
        if (!subject || (v.source ?? '').startsWith('ally_tiamat')) return;
        if (tiamatIsAircraft(subject)) {
          if (this.near(v.position, 200)) this.want('aircraft_down', subject);
          return;
        }
        const src = v.source ?? '';
        if (!src.startsWith('ally') && !src.startsWith('enemy') && this.near(v.position, 50)) this.want('kill_steal', subject);
      }),
      on('wave:start', () => this.want('wave_start', null)),
      on('wave:clear', () => this.want('wave_clear', null)),
    );
  }

  private onCallIn(id: string, position: THREE.Vector3 | null | undefined): void {
    if (this.near(position, CALLIN_CLOSE)) {
      this.want('callin_close', null);
      return;
    }
    switch (id) {
      case 'airstrike':
      case 'attackChopper':
      case 'doorGunner':
        this.want('airstrike', null);
        return;
      case 'warthog':
        this.want('warthog', null);
        return;
      case 'ac130':
        this.want('ac130', null);
        return;
      case 'nuke':
      case 'blackSun':
        this.want('nuke', null);
        return;
      default:
        this.want('callin', null);
    }
  }

  /** An event line: tried now, kept a moment if he is busy. */
  private want(kind: TiamatLineKind, subject: TiamatSubject | null): void {
    this.lastEventAt = this.clock;
    if (!this.has || this.radio.deployedFor < BANTER_AFTER_DEPLOY) return;
    if (this.radio.bark(kind, this.at, false, subject)) {
      this.wish = null;
      return;
    }
    if (this.radio.kindCooldown(kind) > 0) return;
    const w = this.wish;
    if (w) {
      w.kind = kind;
      w.subject = subject;
      w.age = 0;
    } else {
      this.wish = { kind, subject, age: 0 };
    }
  }

  update(dt: number, origin: THREE.Vector3): void {
    this.clock += dt;
    this.at.copy(origin);
    this.has = true;
    for (const [s, left] of this.spotWait) if (left > 0) this.spotWait.set(s, Math.max(0, left - dt));

    // The player going down in co-op (Player.downed); alone, 'player:died' covers it.
    const downed = (this.ctx.player as unknown as { downed?: boolean } | undefined)?.downed === true;
    if (downed && !this.wasDowned && this.playerNear(80)) this.want('player_down', null);
    this.wasDowned = downed;

    this.scanClock -= dt;
    let spotted: TiamatSubject | null = null;
    if (this.scanClock <= 0) {
      this.scanClock = SCAN_EVERY;
      spotted = this.scan();
    }

    if (this.radio.deployedFor < BANTER_AFTER_DEPLOY) return;

    const w = this.wish;
    if (w) {
      w.age += dt;
      if (w.age > WISH_LIFE) this.wish = null;
      else if (this.radio.bark(w.kind, this.at, false, w.subject)) this.wish = null;
      return;
    }

    if (spotted && this.radio.bark('spot', this.at, false, spotted)) return;
    if (spotted) return;

    if (this.fighting) {
      this.lullSaid = false;
      return;
    }
    const sinceFight = this.clock - this.lastFightAt;
    if (!this.lullSaid && sinceFight > LULL_AFTER && this.radio.quietFor > LULL_QUIET) {
      if (this.radio.bark('lull', this.at)) this.lullSaid = true;
      return;
    }
    if (
      this.clock - Math.max(this.lastEventAt, this.lastFightAt) > IDLE_AFTER
      && this.radio.quietFor > IDLE_QUIET
      && this.radio.bark('idle', this.at)
    ) {
      this.lastEventAt = this.clock;
    }
  }

  /** Looks around him. Returns the kind of unit worth naming now, if any. */
  private scan(): TiamatSubject | null {
    _seenBest.subject = null;
    _seenBest.rank = -1;
    let near = 0;
    const at = this.at;
    forEachTiamatSeen(this.ctx, (subject, position) => {
      const d2 = position.distanceToSquared(at);
      if (d2 <= FIGHT_RANGE * FIGHT_RANGE || (tiamatIsAircraft(subject) && d2 <= SEE_AIRCRAFT * SEE_AIRCRAFT)) near++;
      const r = seeRange(subject);
      if (d2 > r * r) return;
      if ((this.spotWait.get(subject) ?? 0) > 0) return;
      const rank = SPOT_RANK[subject];
      if (rank > _seenBest.rank) {
        _seenBest.rank = rank;
        _seenBest.subject = subject;
      }
    });
    this.hostilesNear = near;
    if (near > 0) {
      this.lastFightAt = this.clock;
      this.lastEventAt = this.clock;
    }

    // Cowering soldiers near him.
    const soldiers = (this.ctx.enemies as unknown as { outpost?: { soldiers?: readonly CowerLike[] } } | undefined)?.outpost?.soldiers;
    if (soldiers && this.radio.kindCooldown('cower') <= 0 && this.radio.deployedFor >= BANTER_AFTER_DEPLOY) {
      for (let i = 0; i < soldiers.length; i++) {
        const s = soldiers[i]!;
        if (s.corner === 'cower' && s.e?.alive !== false && this.near(s.e?.position, NEAR)) {
          this.want('cower', null);
          break;
        }
      }
    }
    return _seenBest.subject;
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.wish = null;
    this.playerKills.clear();
    this.hisKills.clear();
  }
}
