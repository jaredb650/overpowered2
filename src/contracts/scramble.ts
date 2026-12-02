/**
 * SCRAMBLE brain chip (docs/proposals/implants-v2.md §4 — Commissar Dynamics).
 *
 * Scrambles a target's neural link with a RANDOM, unpredictable outcome:
 *   - Infantry:  grenade suicide, pistol suicide, turns berserk on his own squad, or wild panic meltdown.
 *   - Tank/APC:  turns allied (fires turret shells at enemy units) or blows hatches & bails mad crew on foot.
 *   - Aircraft:  turns allied (strafes enemies) or kamikazes straight into the nearest enemy tank / cluster.
 *
 * Visual tell: crackling magenta-violet cranial halo + electric arcs, pulsing magenta highlight,
 * `SCRAMBLED` HUD tag (auto-Tags victim), and unhinged SUBTITLE-ONLY voice lines (zero TTS/audio voice gen).
 * Emits `'scramble:triggered'` so squad radio can later react to who went haywire and how.
 */
import * as THREE from 'three';
import { CG, type Ctx } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { HumanoidBone as B } from '../characters/rig';
import type { Vehicle } from '../enemies/vehicles/vehicle';
import { RouteFinder, type NavGrid } from '../enemies/outpost/routes';
import { ScrambleWalker, type WalkBody } from './scrambleWalk';
import { isGuest } from '../core/coop';
import { bossHit } from '../weapons/data';
import type { Chips } from './chips';
import type { TagChip } from './tag';

/** An outright kill's size: `bossHit` turns it into a boss's heavy hit. */
const INSTAKILL = 99999;

export type ScrambleTargetKind = 'infantry' | 'vehicle' | 'aircraft';

export type ScrambleOutcome =
  | 'grenade_suicide'
  | 'pistol_suicide'
  | 'berserk_squad'
  | 'wild_panic'
  | 'vehicle_allied'
  | 'vehicle_bail'
  | 'aircraft_allied'
  | 'aircraft_kamikaze';

declare module '../core/contracts' {
  interface GameEvents {
    /**
     * Hook for future squad-radio reactions: fired whenever Scramble hijacks an enemy unit or vehicle,
     * reporting what went haywire, where, and what unhinged line they screamed.
     */
    'scramble:triggered': {
      targetKind: ScrambleTargetKind;
      uid: number;
      outcome: ScrambleOutcome;
      position: THREE.Vector3;
      line: string;
      squadId?: number;
      /** A teammate's cast, told to this browser: shown here, never sent on (net/world/implants.ts). */
      remote?: boolean;
    };
  }
}

export const SCRAMBLE_RANGE = 75;
export const SCRAMBLE_CONE_COS = Math.cos((5.5 * Math.PI) / 180);
export const SCRAMBLE_COLOR = 0xd838ff;
export const SCRAMBLE_HEX = '#d838ff';

/** Unhinged subtitle-only lines per outcome (NO voice synthesis / NO TTS files). */
export const SCRAMBLE_LINES: Readonly<Record<ScrambleOutcome, readonly string[]>> = {
  grenade_suicide: [
    'WAIT—IS THE PIN SUPPOSED TO BE IN OR OUT?! HAHAHAHA!',
    'THE GRENADE SAYS IT LOVES ME! GROUP HUG, BOYS!',
    'I CAN HEAR THE FUSE SINGING! CATCH THIS, EVERYBODY!',
  ],
  pistol_suicide: [
    'GET OUT OF MY SKULL! I CAN SEE THE WIRES—STOP TALKING!',
    'THE COMMANDER IS INSIDE MY TEETH! HOLD STILL!',
    'MY HELMET IS LYING TO ME! I’LL FIX IT MYSELF!',
  ],
  berserk_squad: [
    'YOU’RE ALL CLONES! EVERY LAST ONE OF YOU IS WEARING MY FACE!',
    'TRAITORS! THE RADIO SAID SHOOT THE SQUAD! SHOOT THEM ALL!',
    'WHO STOLE MY BOOTS?! NOBODY LEAVES THIS SECTOR ALIVE!',
  ],
  wild_panic: [
    'THE SKY IS UPSIDE DOWN! DON’T LOOK AT THE FLOOR!',
    'BEES IN THE OPTICS! EVERYTHING IS MADE OF STATIC!',
    'CANCEL THE WAVE! CANCEL GRAVITY! RUN!!',
  ],
  vehicle_allied: [
    'TURRET SAYS HELLO, BOYS! NEW TARGETING SOLUTION: EVERYBODY!',
    'FIRE CONTROL OVERRIDE! WATCH THIS SHELL, SQUAD!',
    'GUNNER’S LAUGHING—I CAN’T STOP THE AUTOLOADER!',
  ],
  vehicle_bail: [
    'THE ENGINE IS TALKING TO US! BLOW THE HATCHES! OUT, OUT, OUT!',
    'CABIN’S FULL OF GHOSTS! EVERYBODY ON FOOT—FIGHT EVERYTHING!',
    'ABANDON HULL! THE TANK IS WATCHING US!',
  ],
  aircraft_allied: [
    'ROTOR SYNC INVERTED—STRAFING OUR OWN LINE! YEEHAW!',
    'FRIENDLY IFF DELETED! EVERYTHING DOWN THERE LOOKS HOSTILE!',
    'CANNON HOT! CLEARING MY OWN LANDING ZONE!',
  ],
  aircraft_kamikaze: [
    'THAT TANK LOOKS SO WARM—COMING IN HOT! NO BRAKES!',
    'GROUND IS CALLING ME HOME! RAMMING SPEED!!',
    'EYES CLOSED, FULL COLLECTIVE—SEE YOU IN THE CRATER!',
  ],
};

export const SCRAMBLE_BADGE: Readonly<Record<ScrambleOutcome, string>> = {
  grenade_suicide: 'SCRAMBLED · LIVE GRENADE',
  pistol_suicide: 'SCRAMBLED · MELTDOWN',
  berserk_squad: 'SCRAMBLED · BERSERK',
  wild_panic: 'SCRAMBLED · PANIC',
  vehicle_allied: 'SCRAMBLED · ALLIED FCS',
  vehicle_bail: 'SCRAMBLED · CREW BAILED',
  aircraft_allied: 'SCRAMBLED · ALLIED GUNSHIP',
  aircraft_kamikaze: 'SCRAMBLED · KAMIKAZE',
};

interface RichEnemy extends EnemyInstance, WalkBody {
  scriptedNpc?: boolean;
  nonHostile?: boolean;
  squad?: { id?: number } | null;
  downed?: boolean;
}

interface VehicleListHost {
  vehicles?: { readonly live?: readonly Vehicle[] };
  outpost?: { soldierOf?(e: object): { surrendered?: boolean; cuffed?: boolean } | undefined } | null;
}

/** At most this many scrambles run at once (spec section 8): a cast past it is refused, a bail's extra crew go unscrambled. */
export const SCRAMBLE_MAX_ACTIVE = 8;

export interface ScrambledStatus {
  readonly uid: number;
  readonly targetKind: ScrambleTargetKind;
  readonly outcome: ScrambleOutcome;
  readonly badge: string;
  readonly line: string;
  readonly lineRemaining: number;
  readonly headPos: THREE.Vector3;
}

/** A pooled `ScrambledStatus`: written in place every frame. */
interface StatusSlot {
  uid: number;
  targetKind: ScrambleTargetKind;
  outcome: ScrambleOutcome;
  badge: string;
  line: string;
  lineRemaining: number;
  readonly headPos: THREE.Vector3;
}

interface ActiveScramble {
  /** The map key: an enemy's uid, or minus a vehicle's (the two count from 1 apart, so a bare uid can name both). */
  key: number;
  uid: number;
  targetKind: ScrambleTargetKind;
  outcome: ScrambleOutcome;
  enemy: RichEnemy | null;
  vehicle: Vehicle | null;
  kamikazeTarget: Vehicle | EnemyInstance | null;
  elapsed: number;
  duration: number;
  fireTimer: number;
  line: string;
  lineRemaining: number;
  done: boolean;
  /** Pooled 3D halo + crackling arcs, in the scene while it runs. */
  halo: THREE.Group | null;
  /** Pooled live grenade for grenade_suicide. */
  grenadeMesh: THREE.Mesh | null;
  /**
   * Co-op host: the lobby id of the guest who cast it. Everything the scrambled unit does is then that guest's doing, and the
   * kills and score are theirs (net/world/credit.ts). Null: this browser's own player cast it (solo, or the host's own cast).
   */
  caster: string | null;
  /** A guest's picture of a scramble the host runs: halo, subtitle and highlight only, never a step of behaviour or damage. */
  visual: boolean;
  /** Infantry: how he walks (goals and routes only: the enemy manager moves him, `scrambleWalk.ts`). */
  walker: ScrambleWalker | null;
  /** Berserk: when he last turned and which way he is side-stepping. */
  strafeAt: number;
  strafeSide: number;
  /** Wild panic: the next place he runs to, and when he picks another. */
  panicTo: THREE.Vector3;
  panicAt: number;
  /** The unit's `scriptedNpc` before the scramble took its AI, put back at the end (a mission's NPC stays a mission's NPC). */
  wasScripted: boolean;
}

const _fwd = new THREE.Vector3();
const _to = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _down = new THREE.Vector3(0, -1, 0);
const _shot = new THREE.Vector3();
const _ray = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _nav = new THREE.Vector3();

function isAircraftKind(kind: string): boolean {
  return kind === 'chopper' || kind === 'transport' || kind === 'doorGunner';
}

const INFANTRY_OUTCOMES: readonly ScrambleOutcome[] = ['grenade_suicide', 'pistol_suicide', 'berserk_squad', 'wild_panic'];
const VEHICLE_OUTCOMES: readonly ScrambleOutcome[] = ['vehicle_allied', 'vehicle_bail'];
const AIRCRAFT_OUTCOMES: readonly ScrambleOutcome[] = ['aircraft_allied', 'aircraft_kamikaze'];

/** The outcomes a target of `kind` can roll: what the host accepts from a guest's cast. */
export function outcomesFor(kind: ScrambleTargetKind): readonly ScrambleOutcome[] {
  return kind === 'infantry' ? INFANTRY_OUTCOMES : kind === 'vehicle' ? VEHICLE_OUTCOMES : AIRCRAFT_OUTCOMES;
}

/** Halo and grenade parts are built once and shared by every pooled halo, so a cast allocates nothing on the GPU. */
let shared: {
  ringMat: THREE.MeshBasicMaterial; arcMat: THREE.MeshBasicMaterial; grenadeMat: THREE.MeshBasicMaterial;
  outer: THREE.TorusGeometry; inner: THREE.TorusGeometry; arc: THREE.BoxGeometry; grenade: THREE.OctahedronGeometry;
} | null = null;

function parts(): NonNullable<typeof shared> {
  shared ??= {
    ringMat: new THREE.MeshBasicMaterial({ color: SCRAMBLE_COLOR, transparent: true, opacity: 0.9, depthWrite: false }),
    arcMat: new THREE.MeshBasicMaterial({ color: 0xffa8ff, transparent: true, opacity: 0.95, depthWrite: false }),
    grenadeMat: new THREE.MeshBasicMaterial({ color: 0xff3030 }),
    outer: new THREE.TorusGeometry(0.38, 0.028, 6, 20),
    inner: new THREE.TorusGeometry(0.24, 0.022, 6, 16),
    arc: new THREE.BoxGeometry(0.035, 0.28, 0.035),
    grenade: new THREE.OctahedronGeometry(0.11, 0),
  };
  return shared;
}

function buildCranialHalo(): THREE.Group {
  const p = parts();
  const g = new THREE.Group();
  const outer = new THREE.Mesh(p.outer, p.ringMat);
  outer.rotation.x = Math.PI * 0.5;
  const inner = new THREE.Mesh(p.inner, p.ringMat);
  inner.rotation.x = Math.PI * 0.35;
  inner.rotation.y = Math.PI * 0.25;
  g.add(outer, inner);
  // 4 jagged electric cranial arcs around the halo.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const spark = new THREE.Mesh(p.arc, p.arcMat);
    spark.position.set(Math.cos(a) * 0.34, 0.06, Math.sin(a) * 0.34);
    spark.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.45;
    g.add(spark);
  }
  return g;
}

export class ScrambleChip {
  private readonly active = new Map<number, ActiveScramble>();
  private readonly hlMeshes: THREE.Object3D[] = [];
  private readonly statusList: StatusSlot[] = [];
  private readonly statusPool: StatusSlot[] = [];
  private readonly haloPool: THREE.Group[] = [];
  private readonly grenadePool: THREE.Mesh[] = [];
  private pulseClock = 0;
  /** Injectable RNG for deterministic tests. */
  rng: () => number = () => Math.random();

  constructor(
    private readonly ctx: Ctx,
    chips: Chips,
    private readonly tag: TagChip,
  ) {
    tag.isScrambled = uid => this.isScrambled(uid);
    tag.isVehicleScrambled = uid => this.isVehicleScrambled(uid);
    // No `update` or `drop` here: a scramble runs its course on the unit whatever happens to the caster's rack, and the host
    // runs guests' scrambles without the chip fitted itself. Contracts.update steps it every frame (contracts/index.ts).
    chips.registerHandler('scramble', {
      activate: () => this.activate(),
      activeRemaining: 0,
      reset: () => this.reset(),
    });
    for (let i = 0; i < SCRAMBLE_MAX_ACTIVE; i++) {
      this.statusPool.push({ uid: 0, targetKind: 'infantry', outcome: 'wild_panic', badge: '', line: '', lineRemaining: 0, headPos: new THREE.Vector3() });
    }
  }

  /** True while enemy `uid` is scrambled. */
  isScrambled(uid: number): boolean {
    const a = this.active.get(uid);
    return Boolean(a && !a.done);
  }

  /** True while vehicle `uid` is scrambled. */
  isVehicleScrambled(uid: number): boolean {
    const a = this.active.get(-uid);
    return Boolean(a && !a.done);
  }

  outcomeOf(uid: number): ScrambleOutcome | null {
    const a = this.active.get(uid);
    return a && !a.done ? a.outcome : null;
  }

  get activeCount(): number {
    return this.active.size;
  }

  /** Picks a weighted random outcome for the given target category. */
  rollOutcome(kind: ScrambleTargetKind): ScrambleOutcome {
    const r = this.rng();
    if (kind === 'infantry') {
      if (r < 0.30) return 'grenade_suicide';
      if (r < 0.50) return 'pistol_suicide';
      if (r < 0.85) return 'berserk_squad';
      return 'wild_panic';
    }
    if (kind === 'vehicle') {
      return r < 0.55 ? 'vehicle_allied' : 'vehicle_bail';
    }
    return r < 0.55 ? 'aircraft_allied' : 'aircraft_kamikaze';
  }

  private pickLine(outcome: ScrambleOutcome): string {
    const pool = SCRAMBLE_LINES[outcome];
    const idx = Math.min(pool.length - 1, Math.floor(this.rng() * pool.length));
    return pool[idx]!;
  }

  /**
   * Fires Scramble at the target under the crosshair. Returns false if no valid target is aimed at. A co-op guest only draws
   * it and asks the host (net/world/implants.ts), which runs the real thing on its own copy as this guest's doing.
   */
  activate(): boolean {
    if (!this.ctx.player.alive) return false;
    if (this.active.size >= SCRAMBLE_MAX_ACTIVE) {
      this.ctx.audio.play('ui_error', { unaffectedByTime: true });
      this.ctx.hud.callout?.('SCRAMBLE · BANDWIDTH SATURATED');
      return false;
    }
    const hit = this.findTarget();
    if (!hit) {
      this.ctx.audio.play('ui_error', { unaffectedByTime: true });
      this.ctx.hud.callout?.('SCRAMBLE · NO TARGET LOCK');
      return false;
    }
    const visual = isGuest(this.ctx);
    if (hit.kind === 'infantry' && hit.enemy) {
      this.start(hit.enemy, null, this.rollOutcome('infantry'), null, null, visual);
      return true;
    }
    if (hit.vehicle) {
      this.start(null, hit.vehicle, this.rollOutcome(hit.kind), null, null, visual);
      return true;
    }
    return false;
  }

  /** A unit Scramble may take: hostile, not a mission's scripted NPC, not a prisoner or a man with his hands up. */
  private canTake(e: RichEnemy): boolean {
    if (!e.alive || e.nonHostile || e.scriptedNpc || this.active.has(e.uid)) return false;
    const s = (this.ctx.enemies as unknown as VehicleListHost).outpost?.soldierOf?.(e);
    return !s?.surrendered && !s?.cuffed;
  }

  private findTarget(): { kind: ScrambleTargetKind; enemy: RichEnemy | null; vehicle: Vehicle | null } | null {
    const { player, enemies } = this.ctx;
    const eye = player.eye;
    _fwd.copy(player.forward).normalize();
    const maxD2 = SCRAMBLE_RANGE * SCRAMBLE_RANGE;

    let bestKind: ScrambleTargetKind | null = null;
    let bestEnemy: RichEnemy | null = null;
    let bestVehicle: Vehicle | null = null;
    let bestDot = SCRAMBLE_CONE_COS;

    for (const e of enemies.alive) {
      if (!this.canTake(e as RichEnemy)) continue;
      _to.copy(e.center).sub(eye);
      const d2 = _to.lengthSq();
      if (d2 < 0.01 || d2 > maxD2) continue;
      _to.multiplyScalar(1 / Math.sqrt(d2));
      const dot = _to.dot(_fwd);
      if (dot > bestDot) {
        bestDot = dot;
        bestKind = 'infantry';
        bestEnemy = e as RichEnemy;
        bestVehicle = null;
      }
    }

    const vehList = (enemies as unknown as VehicleListHost).vehicles?.live ?? [];
    for (const v of vehList) {
      if (!v.alive || v.retired || this.active.has(-v.uid)) continue;
      _pos.copy(v.center);
      _pos.y += v.aimLift;
      _to.copy(_pos).sub(eye);
      const d2 = _to.lengthSq();
      if (d2 < 0.01 || d2 > maxD2) continue;
      _to.multiplyScalar(1 / Math.sqrt(d2));
      const dot = _to.dot(_fwd);
      if (dot > bestDot) {
        bestDot = dot;
        bestKind = isAircraftKind(v.def.kind) ? 'aircraft' : 'vehicle';
        bestEnemy = null;
        bestVehicle = v;
      }
    }

    return bestKind ? { kind: bestKind, enemy: bestEnemy, vehicle: bestVehicle } : null;
  }

  /** Applies Scramble directly to an infantry unit (also used by tank crew bail-out & tests). */
  scrambleInfantry(enemy: EnemyInstance, forcedOutcome?: ScrambleOutcome): ActiveScramble {
    return this.start(enemy as RichEnemy, null, forcedOutcome ?? this.rollOutcome('infantry'), null, null, false)!;
  }

  /** Applies Scramble directly to an enemy tank, truck, humvee, or aircraft. */
  scrambleVehicle(vehicle: Vehicle, forcedOutcome?: ScrambleOutcome): ActiveScramble {
    const kind: ScrambleTargetKind = isAircraftKind(vehicle.def.kind) ? 'aircraft' : 'vehicle';
    return this.start(null, vehicle, forcedOutcome ?? this.rollOutcome(kind), null, null, false)!;
  }

  /**
   * Co-op: a teammate's Scramble, by its target's uid. On the host (`from` the caster's lobby id) it runs for real as theirs;
   * on a guest it is drawn only. A target that is gone, taken already, or an outcome it cannot have does nothing. True if it ran.
   */
  applyRemote(uid: number, vehicle: boolean, outcome: string, line: string, from: string | null): boolean {
    const visual = isGuest(this.ctx);
    if (vehicle) {
      const list = (this.ctx.enemies as unknown as VehicleListHost).vehicles?.live ?? [];
      const v = list.find(x => x.uid === uid && x.alive && !x.retired);
      if (!v || this.active.has(-uid)) return false;
      const kind: ScrambleTargetKind = isAircraftKind(v.def.kind) ? 'aircraft' : 'vehicle';
      if (!outcomesFor(kind).includes(outcome as ScrambleOutcome)) return false;
      return this.start(null, v, outcome as ScrambleOutcome, line, from, visual) !== null;
    }
    const e = this.ctx.enemies.alive.find(x => x.uid === uid) as RichEnemy | undefined;
    if (!e || !outcomesFor('infantry').includes(outcome as ScrambleOutcome)) return false;
    // The host checks the unit as the caster's own cast would have; a guest draws what the host already decided.
    if (visual ? this.active.has(uid) || !e.alive : !this.canTake(e)) return false;
    return this.start(e, null, outcome as ScrambleOutcome, line, from, visual) !== null;
  }

  private start(
    enemy: RichEnemy | null, vehicle: Vehicle | null, outcome: ScrambleOutcome, wantLine: string | null, caster: string | null, visual: boolean,
  ): ActiveScramble | null {
    const key = vehicle ? -vehicle.uid : enemy!.uid;
    if (this.active.has(key)) return this.active.get(key)!;
    const kind: ScrambleTargetKind = enemy ? 'infantry' : isAircraftKind(vehicle!.def.kind) ? 'aircraft' : 'vehicle';
    const line = wantLine !== null && SCRAMBLE_LINES[outcome].includes(wantLine) ? wantLine : this.pickLine(outcome);
    const duration = enemy
      ? outcome === 'grenade_suicide' ? 1.8 : outcome === 'pistol_suicide' ? 1.1 : outcome === 'berserk_squad' ? 10.0 : 6.0
      : outcome === 'vehicle_bail' ? 3.0 : outcome === 'aircraft_kamikaze' ? 5.0 : 12.0;
    const at = enemy ? enemy.center : vehicle!.center;
    const entry: ActiveScramble = {
      key,
      uid: enemy ? enemy.uid : vehicle!.uid,
      targetKind: kind,
      outcome,
      enemy,
      vehicle,
      kamikazeTarget: null,
      elapsed: 0,
      duration,
      fireTimer: enemy ? 0.35 : 0.6,
      line,
      lineRemaining: enemy ? Math.min(duration + 1.5, 4.5) : 4.5,
      done: false,
      halo: this.mountHalo(at, enemy ? 1.0 : kind === 'aircraft' ? 3.2 : 2.6),
      grenadeMesh: outcome === 'grenade_suicide' ? this.mountGrenade(at) : null,
      caster,
      visual,
      wasScripted: enemy?.scriptedNpc === true,
      walker: enemy && !visual ? new ScrambleWalker(() => this.routes()) : null,
      strafeAt: 0,
      strafeSide: 1,
      panicTo: new THREE.Vector3(),
      panicAt: 0,
    };
    // Take over AI so the scrambled unit acts out its meltdown instead of shooting the player. A guest's copy is the host's
    // puppet already: its AI is not its own to take.
    if (enemy && !visual) {
      enemy.scriptedNpc = true;
      entry.walker!.begin(enemy);
    }
    if (vehicle && outcome === 'aircraft_kamikaze' && !visual) entry.kamikazeTarget = this.findKamikazeTarget(vehicle);
    // Turned: its own guns now fire for the player's side, and it forgets who it was aiming at (enemies/vehicles/vehicle.ts).
    if (vehicle && !visual && (outcome === 'vehicle_allied' || outcome === 'aircraft_allied')) {
      vehicle.allied = { caster };
      vehicle.retarget?.();
    }
    this.active.set(key, entry);

    // Auto-Tag the victim so the SCRAMBLED state shows through walls (a teammate's is a shared tag, sent by nobody).
    const teammates = caster !== null || (visual && wantLine !== null);
    if (enemy) this.tag.tagEnemy(enemy, teammates);
    else this.tag.tagVehicle(vehicle!, teammates);
    this.notifyTriggered(entry, enemy ? enemy.position : vehicle!.position, enemy?.squad?.id, wantLine !== null);

    if (outcome === 'vehicle_bail' && !visual) this.credited(entry, () => this.executeVehicleBail(entry));
    return entry;
  }

  /**
   * `remote`: a teammate's cast, told to this browser. It is shown and heard here, but never sent on again (the host relays it
   * to the others), so the event carries the flag for net/world/implants.ts.
   */
  private notifyTriggered(entry: ActiveScramble, pos: THREE.Vector3, squadId: number | undefined, remote: boolean): void {
    this.ctx.audio.play('perk_chainStorm', { unaffectedByTime: true });
    // Subtitle-only feed line (no TTS audio generated or played).
    this.ctx.hud.feed?.(`[SCRAMBLED] "${entry.line}"`, SCRAMBLE_HEX);
    if (!remote) this.ctx.hud.callout?.(SCRAMBLE_BADGE[entry.outcome]);
    this.ctx.events.emit('scramble:triggered', {
      targetKind: entry.targetKind,
      uid: entry.uid,
      outcome: entry.outcome,
      position: pos.clone(),
      line: entry.line,
      squadId,
      remote,
    });
  }

  /** Runs `work` as the caster's doing: on a co-op host every hit and kill in it is theirs (net/world/credit.ts). */
  private credited(entry: ActiveScramble, work: () => void): void {
    const world = this.ctx.coop?.hosting ? this.ctx.coop.world : null;
    if (!world) {
      work();
      return;
    }
    const before = world.creditAs(entry.caster);
    try {
      work();
    } finally {
      world.creditAs(before);
    }
  }

  private mountHalo(at: THREE.Vector3, scale: number): THREE.Group | null {
    const scene = this.ctx.render?.scene;
    if (!scene?.add) return null;
    const g = this.haloPool.pop() ?? buildCranialHalo();
    g.scale.setScalar(scale);
    g.position.copy(at);
    g.rotation.set(0, 0, 0);
    scene.add(g);
    return g;
  }

  private mountGrenade(at: THREE.Vector3): THREE.Mesh | null {
    const scene = this.ctx.render?.scene;
    if (!scene?.add) return null;
    const p = parts();
    const m = this.grenadePool.pop() ?? new THREE.Mesh(p.grenade, p.grenadeMat);
    m.position.copy(at);
    m.scale.setScalar(1);
    scene.add(m);
    return m;
  }

  /** Takes the halo and grenade out of the scene and back to their pools (the shared parts are never disposed). */
  private disposeVisuals(entry: ActiveScramble): void {
    if (entry.halo) {
      entry.halo.parent?.remove(entry.halo);
      if (this.haloPool.length < SCRAMBLE_MAX_ACTIVE * 2) this.haloPool.push(entry.halo);
    }
    if (entry.grenadeMesh) {
      entry.grenadeMesh.parent?.remove(entry.grenadeMesh);
      if (this.grenadePool.length < SCRAMBLE_MAX_ACTIVE * 2) this.grenadePool.push(entry.grenadeMesh);
    }
    entry.halo = null;
    entry.grenadeMesh = null;
  }

  /** Gives the unit back what the scramble took: his own AI and movement, or a machine's own side and aim. */
  private release(entry: ActiveScramble): void {
    if (entry.visual) return;
    if (entry.enemy) {
      entry.walker?.end(entry.enemy);
      entry.enemy.scriptedNpc = entry.wasScripted;
    }
    if (entry.vehicle?.allied) {
      entry.vehicle.allied = null;
      entry.vehicle.retarget?.();
    }
  }

  private ownRoutes: RouteFinder | null = null;
  private navBroken = false;

  /** The way-finder every Scrambled man walks by: the outpost's, or one built on the map's nav graph. Null on a page with no nav. */
  private routes(): RouteFinder | null {
    const shared = (this.ctx.enemies as unknown as { outpost?: { routes?: RouteFinder } }).outpost?.routes;
    if (shared?.ready) return shared;
    if (this.ownRoutes?.ready) return this.ownRoutes;
    const nav = this.ctx.world?.nav as unknown as NavGrid | undefined;
    if (this.navBroken || !nav?.nodeCount || !nav.colStart || !nav.px) return null;
    const finder = new RouteFinder();
    try {
      finder.build(nav);
    } catch {
      // A nav that is not a real grid (a test stub): no routes, and he walks straight at his goal.
      this.navBroken = true;
      return null;
    }
    this.ownRoutes = finder;
    return finder;
  }

  /** True when nothing solid stands between two points (a Scrambled man shoots through no wall). */
  private clearShot(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const physics = this.ctx.physics;
    if (!physics?.raycast) return true;
    _ray.subVectors(to, from);
    const d = _ray.length();
    if (d < 0.5) return true;
    _ray.multiplyScalar(1 / d);
    const hit = physics.raycast(from, _ray, d - 0.3, CG.World) as { distance?: unknown } | null;
    // A real hit has a distance; anything else (no hit, or a stub physics) is a clear line.
    return !hit || typeof hit.distance !== 'number';
  }

  /** Ends a scramble: the unit's own AI back as it was, the visuals put away. */
  private finish(entry: ActiveScramble): void {
    this.release(entry);
    this.disposeVisuals(entry);
    this.active.delete(entry.key);
  }

  private findKamikazeTarget(aircraft: Vehicle): Vehicle | EnemyInstance | null {
    const vehList = (this.ctx.enemies as unknown as VehicleListHost).vehicles?.live ?? [];
    // Prefer an enemy tank first (owner design: "kamikazes into a tank").
    let bestTank: Vehicle | null = null;
    let bestD2 = Infinity;
    for (const v of vehList) {
      if (!v.alive || v.retired || v.uid === aircraft.uid || isAircraftKind(v.def.kind)) continue;
      const d2 = v.position.distanceToSquared(aircraft.position);
      const priority = v.def.kind === 'tank' ? d2 * 0.25 : d2;
      if (priority < bestD2) {
        bestD2 = priority;
        bestTank = v;
      }
    }
    if (bestTank) return bestTank;

    // Fallback: nearest alive enemy infantry unit.
    let bestInf: EnemyInstance | null = null;
    let bestInfD2 = Infinity;
    for (const e of this.ctx.enemies.alive) {
      if (!e.alive) continue;
      const d2 = e.position.distanceToSquared(aircraft.position);
      if (d2 < bestInfD2) {
        bestInfD2 = d2;
        bestInf = e;
      }
    }
    return bestInf;
  }

  private executeVehicleBail(entry: ActiveScramble): void {
    const vehicle = entry.vehicle!;
    // Blow the hatches (real vehicle damage, so a hull it finishes leaves its wreck) and put 3 mad crew on foot around it.
    _pos.copy(vehicle.center);
    _pos.y += 1.4;
    vehicle.take(Math.max(250, vehicle.def.health * 0.45), null, 'scramble_bail', _pos);
    const offsets: readonly [number, number][] = [[3.2, 0], [-3.2, 0.8], [0.5, 3.2]];
    for (let i = 0; i < offsets.length; i++) {
      const [ox, oz] = offsets[i]!;
      const spawnAt = new THREE.Vector3(vehicle.position.x + ox, vehicle.position.y, vehicle.position.z + oz);
      // On the floor, not inside the hull or a wall: the nearest walkable spot to the offset.
      if (this.ctx.world?.nav?.nearest?.(spawnAt, 4, _nav)) spawnAt.copy(_nav);
      const crewman = this.ctx.enemies.spawn('trooper', spawnAt);
      if (crewman && this.active.size < SCRAMBLE_MAX_ACTIVE) {
        this.start(crewman as RichEnemy, null, i % 2 === 0 ? 'berserk_squad' : 'wild_panic', null, entry.caster, false);
      }
    }
    this.ctx.combat.explode(_pos.clone(), {
      radius: 4.5,
      damage: 80,
      team: 'player',
      source: 'scramble_bail',
      kind: 'grenade',
      scale: 0.9,
    });
  }

  private nearestHostileEnemy(from: THREE.Vector3, excludeUid: number, maxDist: number): EnemyInstance | null {
    let best: EnemyInstance | null = null;
    let bestD2 = maxDist * maxDist;
    for (const e of this.ctx.enemies.alive) {
      if (!e.alive || e.uid === excludeUid) continue;
      const d2 = e.position.distanceToSquared(from);
      if (d2 < bestD2) {
        bestD2 = d2;
        best = e;
      }
    }
    return best;
  }

  /** Every frame, fitted or not (contracts/index.ts): world time, as the units it drives live on it. */
  update(dt: number): void {
    this.pulseClock += dt;
    this.hlMeshes.length = 0;

    for (const entry of this.active.values()) {
      entry.elapsed += dt;
      if (entry.lineRemaining > 0) entry.lineRemaining = Math.max(0, entry.lineRemaining - dt);

      if (entry.visual) this.stepVisual(entry);
      else if (entry.targetKind === 'infantry') this.credited(entry, () => this.stepInfantry(entry, dt));
      else this.credited(entry, () => this.stepVehicle(entry, dt));

      if (entry.done) {
        this.finish(entry);
        continue;
      }

      // Update cranial halo position & spin.
      this.syncHalo(entry, dt);

      // Collect meshes for pulsing magenta-violet highlight.
      if (entry.enemy?.alive && entry.enemy.char?.mesh) {
        this.hlMeshes.push(entry.enemy.char.mesh);
      } else if (entry.vehicle?.alive) {
        for (const m of entry.vehicle.meshes) this.hlMeshes.push(m);
      }
    }

    if (this.hlMeshes.length > 0) {
      const pulse = 0.72 + 0.28 * Math.sin(this.pulseClock * 12);
      this.ctx.render.highlight(this.hlMeshes, SCRAMBLE_COLOR, pulse, 0.35);
    }
  }

  /** A guest's drawn copy: it lasts as the host's does, or until the unit is gone. The host's snapshots move the unit. */
  private stepVisual(entry: ActiveScramble): void {
    const gone = entry.enemy ? !entry.enemy.alive : !entry.vehicle?.alive || entry.vehicle.retired;
    if (gone || entry.elapsed >= entry.duration + 0.5) entry.done = true;
    else if (entry.grenadeMesh && entry.enemy) this.holdGrenade(entry, entry.enemy);
  }

  private holdGrenade(entry: ActiveScramble, e: RichEnemy): void {
    const g = entry.grenadeMesh!;
    g.position.set(Math.sin(e.yaw) * 0.35, 0.55, Math.cos(e.yaw) * 0.35).add(e.center);
    g.scale.setScalar(1 + 0.35 * Math.sin(entry.elapsed * 28));
  }

  /** What kills a unit outright: everything he has, or a boss's heavy hit (weapons/data.ts `bossHit`), never a boss's end. */
  private lethal(e: EnemyInstance, extra: number): number {
    return e.isBoss ? bossHit(true, INSTAKILL) : e.health + e.armor + extra;
  }

  private stepInfantry(entry: ActiveScramble, dt: number): void {
    const e = entry.enemy;
    if (!e || !e.alive) {
      entry.done = true;
      return;
    }

    switch (entry.outcome) {
      case 'grenade_suicide': {
        // Sprints toward the nearest man holding a glowing live grenade, then detonates. He runs the nav route like anyone.
        const buddy = this.nearestHostileEnemy(e.position, e.uid, 20);
        if (buddy) entry.walker!.walk(e, buddy.position, 1.25, entry.elapsed);
        else this.spinOnSpot(entry, e, dt, 4.5);
        if (entry.grenadeMesh) this.holdGrenade(entry, e);
        if (entry.elapsed >= entry.duration) {
          entry.done = true;
          this.ctx.combat.explode(e.center.clone(), {
            radius: 5.5,
            damage: 185,
            team: 'player',
            source: 'scramble_grenade',
            kind: 'grenade',
            scale: 1.1,
          });
          if (e.alive) {
            this.ctx.enemies.applyDamage(e, {
              amount: this.lethal(e, 100),
              type: 'explosive',
              source: 'scramble_grenade',
              point: e.center.clone(),
              dir: _up.clone(),
              force: 18,
            });
          }
        }
        break;
      }

      case 'pistol_suicide': {
        // Trembles briefly, then shoots himself in the head.
        entry.walker!.stand(e);
        e.yaw += Math.sin(entry.elapsed * 32) * dt * 2.2;
        if (entry.elapsed >= entry.duration) {
          entry.done = true;
          this.ctx.audio.play('enemy_pistol', { position: e.center });
          _shot.copy(e.center);
          _shot.y += 0.6;
          this.ctx.enemies.applyDamage(e, {
            amount: this.lethal(e, 250),
            type: 'bullet',
            source: 'scramble_pistol',
            region: 'head',
            point: _shot.clone(),
            dir: new THREE.Vector3(Math.sin(e.yaw), 0.1, Math.cos(e.yaw)),
            force: 12,
          });
        }
        break;
      }

      case 'berserk_squad': {
        // Hunts his own squadmates, and only them: he walks to one by the route, then stands off and side-steps while he shoots.
        // The player is never his target (nothing here aims at, or damages, anyone but another enemy).
        const target = this.nearestHostileEnemy(e.position, e.uid, 45);
        if (target) {
          _dir.copy(target.position).sub(e.position);
          _dir.y = 0;
          const dist = _dir.length();
          if (dist > 0.1) _dir.multiplyScalar(1 / dist);
          _eye.copy(e.center);
          const sees = dist < 7 && this.clearShot(_eye, target.center);
          if (sees) {
            // Close enough and a clear line: face him, side-step, shoot.
            e.yaw = Math.atan2(_dir.x, _dir.z);
            if (entry.elapsed >= entry.strafeAt) {
              entry.strafeAt = entry.elapsed + 1.1;
              entry.strafeSide = -entry.strafeSide;
            }
            _pos.set(e.position.x + _dir.z * entry.strafeSide * 1.6, e.position.y, e.position.z - _dir.x * entry.strafeSide * 1.6);
            entry.walker!.sidestep(e, _pos, 0.7);
            entry.fireTimer -= dt;
            if (entry.fireTimer <= 0) {
              entry.fireTimer = 0.55;
              this.ctx.audio.play('enemy_shoot', { position: e.center });
              this.ctx.enemies.applyDamage(target, {
                amount: 34,
                type: 'bullet',
                source: 'scramble_berserk',
                point: target.center.clone(),
                dir: _dir.clone(),
                force: 5,
              });
            }
          } else {
            entry.walker!.walk(e, target.position, 1.2, entry.elapsed);
          }
        } else {
          entry.walker!.stand(e);
          e.yaw += dt * 3.0;
        }
        if (entry.elapsed >= entry.duration) entry.done = true;
        break;
      }

      case 'wild_panic': {
        // Sprints about screaming, firing wildly into the sky: from one reachable spot to the next, never through a wall.
        if (entry.elapsed >= entry.panicAt) this.pickPanicSpot(entry, e);
        if (entry.walker!.walk(e, entry.panicTo, 1.3, entry.elapsed) < 0.8) entry.panicAt = 0;
        entry.fireTimer -= dt;
        if (entry.fireTimer <= 0) {
          entry.fireTimer = 0.7;
          this.ctx.audio.play('enemy_shoot', { position: e.center });
        }
        if (entry.elapsed >= entry.duration) {
          entry.done = true;
          this.ctx.enemies.applyDamage(e, {
            amount: Math.max(20, e.health * 0.35),
            type: 'shock',
            source: 'scramble_panic',
            point: e.center.clone(),
            dir: _down.clone(),
            force: 4,
          });
        }
        break;
      }
    }
  }

  /** A man with no walkable goal turns on the spot. */
  private spinOnSpot(entry: ActiveScramble, e: RichEnemy, dt: number, rate: number): void {
    entry.walker!.stand(e);
    e.yaw += dt * rate;
  }

  /** Somewhere new for a panicking man to run: 5 to 12 m off, on the walkable floor, with a route to it. */
  private pickPanicSpot(entry: ActiveScramble, e: RichEnemy): void {
    entry.panicAt = entry.elapsed + 0.9 + this.rng() * 1.1;
    const nav = this.ctx.world?.nav;
    const finder = this.routes();
    for (let i = 0; i < 6; i++) {
      const a = this.rng() * Math.PI * 2;
      const d = 5 + this.rng() * 7;
      _pos.set(e.position.x + Math.sin(a) * d, e.position.y, e.position.z + Math.cos(a) * d);
      if (nav?.nearest) {
        if (!nav.nearest(_pos, 3, _nav)) continue;
        _pos.copy(_nav);
      }
      entry.panicTo.copy(_pos);
      entry.walker!.retarget();
      // Only a place he can really get to: a spot behind a wall with a long way round is not worth running for.
      if (!finder) return;
      const r = entry.walker!;
      if (r.reach(e, _pos, finder) <= d * 2.5) return;
    }
    // Nowhere sensible: keep the last pick (or stay put).
    entry.panicTo.copy(e.position);
  }

  private stepVehicle(entry: ActiveScramble, dt: number): void {
    const v = entry.vehicle;
    if (!v || !v.alive || v.retired) {
      entry.done = true;
      return;
    }

    switch (entry.outcome) {
      case 'vehicle_allied':
      case 'aircraft_allied': {
        // Nothing is faked here: the machine's own turret, cannon, MG and rockets now fire for the player's side at enemy men and
        // machines (`Vehicle.allied`, `VehicleSystem.findGroundTarget`), and never at the player, a teammate or an ally.
        if (entry.elapsed >= entry.duration) entry.done = true;
        break;
      }

      case 'vehicle_bail': {
        if (entry.elapsed >= entry.duration) entry.done = true;
        break;
      }

      case 'aircraft_kamikaze': {
        // Dive straight into the locked enemy tank (or enemy cluster) and detonate in a massive fireball!
        const tgt = entry.kamikazeTarget;
        const aimPos = tgt && tgt.alive
          ? tgt.position
          : (this.nearestHostileEnemy(v.position, -1, 140)?.position ?? _pos.set(v.position.x, 0, v.position.z));
        _dir.copy(aimPos).sub(v.position);
        const dist = _dir.length();
        if (dist > 0.5) {
          _dir.multiplyScalar(1 / dist);
          v.position.addScaledVector(_dir, 42 * dt);
        }
        if (dist <= 5.5 || v.position.y <= 1.5 || entry.elapsed >= entry.duration) {
          entry.done = true;
          const impact = aimPos.clone();
          this.ctx.combat.explode(impact, {
            radius: 12,
            damage: 450,
            team: 'player',
            source: 'scramble_kamikaze',
            kind: 'rocket',
            scale: 2.0,
          });
          // The aircraft goes down for real (its wreck and kill come from its own destroy), and the tank it hit takes the ram.
          v.take(v.health + 1, null, 'scramble_kamikaze', impact);
          if (tgt && 'parts' in tgt && tgt.alive) tgt.take(450, null, 'scramble_kamikaze', impact);
        }
        break;
      }
    }
  }

  private syncHalo(entry: ActiveScramble, dt: number): void {
    const h = entry.halo;
    if (!h) return;
    if (entry.enemy) {
      const head = entry.enemy.char?.bones?.[B.head];
      if (head) head.getWorldPosition(h.position);
      else {
        h.position.copy(entry.enemy.center);
        h.position.y += 0.72;
      }
      h.position.y += 0.22;
    } else if (entry.vehicle) {
      h.position.copy(entry.vehicle.center);
      h.position.y += entry.vehicle.def.roof + 0.65;
    }
    h.rotation.y += dt * 6.5;
    h.rotation.z = Math.sin(this.pulseClock * 18) * 0.25;
  }

  /** Live scrambled unit statuses (for `TagHud` badges & overhead subtitle-only lines). Pooled: valid until the next call. */
  readScrambled(): readonly ScrambledStatus[] {
    const out = this.statusList;
    out.length = 0;
    for (const entry of this.active.values()) {
      if (entry.done || out.length >= this.statusPool.length) continue;
      const slot = this.statusPool[out.length]!;
      const headPos = slot.headPos;
      if (entry.enemy) {
        const bone = entry.enemy.char?.bones?.[B.head];
        if (bone) bone.getWorldPosition(headPos);
        else {
          headPos.copy(entry.enemy.center);
          headPos.y += 0.75;
        }
      } else if (entry.vehicle) {
        headPos.copy(entry.vehicle.center);
        headPos.y += entry.vehicle.def.roof + 0.8;
      }
      slot.uid = entry.uid;
      slot.targetKind = entry.targetKind;
      slot.outcome = entry.outcome;
      slot.badge = SCRAMBLE_BADGE[entry.outcome];
      slot.line = entry.line;
      slot.lineRemaining = entry.lineRemaining;
      out.push(slot);
    }
    return out;
  }

  reset(): void {
    for (const entry of this.active.values()) {
      this.release(entry);
      this.disposeVisuals(entry);
    }
    this.active.clear();
    this.statusList.length = 0;
    this.pulseClock = 0;
  }
}
