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
import type { Ctx } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { HumanoidBone as B } from '../characters/rig';
import type { Vehicle } from '../enemies/vehicles/vehicle';
import { CHIPS, type Chips } from './chips';
import type { TagChip } from './tag';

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

interface RichEnemy extends EnemyInstance {
  scriptedNpc?: boolean;
  nonHostile?: boolean;
  squad?: { id?: number } | null;
  downed?: boolean;
}

interface VehicleListHost {
  vehicles?: { readonly live?: readonly Vehicle[] };
}

export interface ScrambledStatus {
  readonly uid: number;
  readonly targetKind: ScrambleTargetKind;
  readonly outcome: ScrambleOutcome;
  readonly badge: string;
  readonly line: string;
  readonly lineRemaining: number;
  readonly headPos: THREE.Vector3;
}

interface ActiveScramble {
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
  /** 3D visual halo + crackling arc group mounted in scene. */
  halo: THREE.Group | null;
  /** Live armed grenade mesh for grenade_suicide outcome. */
  grenadeMesh: THREE.Mesh | null;
}

const _fwd = new THREE.Vector3();
const _to = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _dir = new THREE.Vector3();

function isAircraftKind(kind: string): boolean {
  return kind === 'chopper' || kind === 'transport' || kind === 'doorGunner';
}

function buildCranialHalo(): THREE.Group {
  const g = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({
    color: SCRAMBLE_COLOR,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const outer = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.028, 6, 20), ringMat);
  outer.rotation.x = Math.PI * 0.5;
  const inner = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.022, 6, 16), ringMat);
  inner.rotation.x = Math.PI * 0.35;
  inner.rotation.y = Math.PI * 0.25;
  g.add(outer, inner);

  // 4 jagged electric cranial arcs around the halo.
  const arcMat = new THREE.MeshBasicMaterial({ color: 0xffa8ff, transparent: true, opacity: 0.95, depthWrite: false });
  const arcGeo = new THREE.BoxGeometry(0.035, 0.28, 0.035);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const spark = new THREE.Mesh(arcGeo, arcMat);
    spark.position.set(Math.cos(a) * 0.34, 0.06, Math.sin(a) * 0.34);
    spark.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.45;
    g.add(spark);
  }
  return g;
}

function buildLiveGrenade(): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({ color: 0xff3030 });
  return new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), mat);
}

export class ScrambleChip {
  private readonly active = new Map<number, ActiveScramble>();
  private readonly hlMeshes: THREE.Object3D[] = [];
  private readonly statusList: ScrambledStatus[] = [];
  private pulseClock = 0;
  /** Injectable RNG for deterministic tests. */
  rng: () => number = () => Math.random();

  constructor(
    private readonly ctx: Ctx,
    chips: Chips,
    private readonly tag: TagChip,
  ) {
    tag.isScrambled = uid => this.isScrambled(uid);
    chips.registerHandler('scramble', {
      activate: () => this.activate(),
      activeRemaining: 0,
      update: dt => this.update(dt),
      reset: () => this.reset(),
    });
  }

  isScrambled(uid: number): boolean {
    const a = this.active.get(uid);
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

  /** Fires Scramble at the target under the crosshair. Returns false if no valid target is aimed at. */
  activate(): boolean {
    if (!this.ctx.player.alive) return false;
    const hit = this.findTarget();
    if (!hit) {
      this.ctx.audio.play('ui_error', { unaffectedByTime: true });
      this.ctx.hud.callout?.('SCRAMBLE · NO TARGET LOCK');
      return false;
    }
    if (hit.kind === 'infantry' && hit.enemy) {
      this.scrambleInfantry(hit.enemy);
      return true;
    }
    if (hit.vehicle) {
      this.scrambleVehicle(hit.vehicle);
      return true;
    }
    return false;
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
      if (!e.alive || this.active.has(e.uid)) continue;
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
      if (!v.alive || v.retired || this.active.has(v.uid)) continue;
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
    const rich = enemy as RichEnemy;
    const outcome = forcedOutcome ?? this.rollOutcome('infantry');
    const line = this.pickLine(outcome);
    const duration = outcome === 'grenade_suicide' ? 1.8
      : outcome === 'pistol_suicide' ? 1.1
        : outcome === 'berserk_squad' ? 10.0
          : 6.0;

    // Take over AI so the scrambled unit acts out its neural meltdown instead of shooting the player.
    rich.scriptedNpc = true;

    const halo = this.mountHalo(enemy.center, 1.0);
    const grenadeMesh = outcome === 'grenade_suicide' ? this.mountGrenade(enemy.center) : null;

    const entry: ActiveScramble = {
      uid: enemy.uid,
      targetKind: 'infantry',
      outcome,
      enemy: rich,
      vehicle: null,
      kamikazeTarget: null,
      elapsed: 0,
      duration,
      fireTimer: 0.35,
      line,
      lineRemaining: Math.min(duration + 1.5, 4.5),
      done: false,
      halo,
      grenadeMesh,
    };
    this.active.set(enemy.uid, entry);

    // Auto-Tag victim so the SCRAMBLED state is immediately visible through walls & to teammates.
    this.tag.tagEnemy(enemy, false);
    this.notifyTriggered(entry, enemy.position, rich.squad?.id);
    return entry;
  }

  /** Applies Scramble directly to an enemy tank, truck, humvee, or aircraft. */
  scrambleVehicle(vehicle: Vehicle, forcedOutcome?: ScrambleOutcome): ActiveScramble {
    const kind: ScrambleTargetKind = isAircraftKind(vehicle.def.kind) ? 'aircraft' : 'vehicle';
    const outcome = forcedOutcome ?? this.rollOutcome(kind);
    const line = this.pickLine(outcome);
    const duration = outcome === 'vehicle_bail' ? 3.0
      : outcome === 'aircraft_kamikaze' ? 5.0
        : 12.0;

    const halo = this.mountHalo(vehicle.center, kind === 'aircraft' ? 3.2 : 2.6);
    const kamikazeTarget = outcome === 'aircraft_kamikaze' ? this.findKamikazeTarget(vehicle) : null;

    const entry: ActiveScramble = {
      uid: vehicle.uid,
      targetKind: kind,
      outcome,
      enemy: null,
      vehicle,
      kamikazeTarget,
      elapsed: 0,
      duration,
      fireTimer: 0.6,
      line,
      lineRemaining: 4.5,
      done: false,
      halo,
      grenadeMesh: null,
    };
    this.active.set(vehicle.uid, entry);
    this.tag.tagVehicle(vehicle, false);
    this.notifyTriggered(entry, vehicle.position);

    if (outcome === 'vehicle_bail') {
      this.executeVehicleBail(vehicle);
    }
    return entry;
  }

  private notifyTriggered(entry: ActiveScramble, pos: THREE.Vector3, squadId?: number): void {
    this.ctx.audio.play('perk_chainStorm', { unaffectedByTime: true });
    // Subtitle-only feed line (no TTS audio generated or played).
    this.ctx.hud.feed?.(`[SCRAMBLED] "${entry.line}"`, SCRAMBLE_HEX);
    this.ctx.hud.callout?.(SCRAMBLE_BADGE[entry.outcome]);
    this.ctx.events.emit('scramble:triggered', {
      targetKind: entry.targetKind,
      uid: entry.uid,
      outcome: entry.outcome,
      position: pos.clone(),
      line: entry.line,
      squadId,
    });
  }

  private mountHalo(at: THREE.Vector3, scale: number): THREE.Group | null {
    const scene = this.ctx.render?.scene;
    if (!scene?.add) return null;
    const g = buildCranialHalo();
    g.scale.setScalar(scale);
    g.position.copy(at);
    scene.add(g);
    return g;
  }

  private mountGrenade(at: THREE.Vector3): THREE.Mesh | null {
    const scene = this.ctx.render?.scene;
    if (!scene?.add) return null;
    const m = buildLiveGrenade();
    m.position.copy(at);
    scene.add(m);
    return m;
  }

  private disposeVisuals(entry: ActiveScramble): void {
    if (entry.halo?.parent) entry.halo.parent.remove(entry.halo);
    if (entry.grenadeMesh?.parent) entry.grenadeMesh.parent.remove(entry.grenadeMesh);
    entry.halo = null;
    entry.grenadeMesh = null;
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

  private executeVehicleBail(vehicle: Vehicle): void {
    // Damage vehicle & spawn 3 panicked/berserk crew members around the hull.
    vehicle.health = Math.max(0, vehicle.health - Math.max(250, vehicle.def.health * 0.45));
    const offsets: readonly [number, number][] = [[3.2, 0], [-3.2, 0.8], [0.5, 3.2]];
    for (let i = 0; i < offsets.length; i++) {
      const [ox, oz] = offsets[i]!;
      const spawnAt = new THREE.Vector3(vehicle.position.x + ox, vehicle.position.y, vehicle.position.z + oz);
      const crewman = this.ctx.enemies.spawn('trooper', spawnAt);
      if (crewman) {
        this.scrambleInfantry(crewman, i % 2 === 0 ? 'berserk_squad' : 'wild_panic');
      }
    }
    this.ctx.combat.explode(vehicle.center.clone().add(new THREE.Vector3(0, 1.4, 0)), {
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

  update(dt: number): void {
    this.pulseClock += dt;
    this.hlMeshes.length = 0;

    for (const [uid, entry] of this.active) {
      entry.elapsed += dt;
      if (entry.lineRemaining > 0) entry.lineRemaining = Math.max(0, entry.lineRemaining - dt);

      if (entry.targetKind === 'infantry') {
        this.stepInfantry(entry, dt);
      } else {
        this.stepVehicle(entry, dt);
      }

      if (entry.done) {
        if (entry.enemy) entry.enemy.scriptedNpc = false;
        this.disposeVisuals(entry);
        this.active.delete(uid);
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

  private stepInfantry(entry: ActiveScramble, dt: number): void {
    const e = entry.enemy;
    if (!e || !e.alive) {
      entry.done = true;
      return;
    }

    switch (entry.outcome) {
      case 'grenade_suicide': {
        // Sprints erratically toward nearby squadmates holding a glowing live grenade, then detonates!
        const buddy = this.nearestHostileEnemy(e.position, e.uid, 20);
        if (buddy) {
          _dir.copy(buddy.position).sub(e.position);
          _dir.y = 0;
          if (_dir.lengthSq() > 0.04) {
            _dir.normalize();
            e.yaw = Math.atan2(_dir.x, _dir.z);
            e.position.addScaledVector(_dir, 5.2 * dt);
            e.center.addScaledVector(_dir, 5.2 * dt);
          }
        } else {
          e.yaw += dt * 4.5;
        }
        if (entry.grenadeMesh) {
          entry.grenadeMesh.position.copy(e.center).add(new THREE.Vector3(Math.sin(e.yaw) * 0.35, 0.55, Math.cos(e.yaw) * 0.35));
          entry.grenadeMesh.scale.setScalar(1 + 0.35 * Math.sin(entry.elapsed * 28));
        }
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
              amount: e.health + e.armor + 100,
              type: 'explosive',
              source: 'scramble_grenade',
              point: e.center.clone(),
              dir: new THREE.Vector3(0, 1, 0),
              force: 18,
            });
          }
        }
        break;
      }

      case 'pistol_suicide': {
        // Trembles briefly, then shoots himself in the head.
        e.yaw += Math.sin(entry.elapsed * 32) * dt * 2.2;
        if (entry.elapsed >= entry.duration) {
          entry.done = true;
          this.ctx.audio.play('enemy_pistol', { position: e.center });
          this.ctx.enemies.applyDamage(e, {
            amount: e.health + e.armor + 250,
            type: 'bullet',
            source: 'scramble_pistol',
            region: 'head',
            point: e.center.clone().add(new THREE.Vector3(0, 0.6, 0)),
            dir: new THREE.Vector3(Math.sin(e.yaw), 0.1, Math.cos(e.yaw)),
            force: 12,
          });
        }
        break;
      }

      case 'berserk_squad': {
        // Hunts and shoots his own squadmates!
        const target = this.nearestHostileEnemy(e.position, e.uid, 45);
        if (target) {
          _dir.copy(target.position).sub(e.position);
          _dir.y = 0;
          const dist = _dir.length();
          if (dist > 0.1) {
            _dir.multiplyScalar(1 / dist);
            e.yaw = Math.atan2(_dir.x, _dir.z);
            if (dist > 6) {
              e.position.addScaledVector(_dir, 4.4 * dt);
              e.center.addScaledVector(_dir, 4.4 * dt);
            }
          }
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
          e.yaw += dt * 3.0;
        }
        if (entry.elapsed >= entry.duration) entry.done = true;
        break;
      }

      case 'wild_panic': {
        // Sprints in frantic zigzag circles, firing wildly into the sky, then collapses.
        const spin = Math.sin(entry.elapsed * 4.2) * 3.5;
        e.yaw += spin * dt;
        _dir.set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
        e.position.addScaledVector(_dir, 4.8 * dt);
        e.center.addScaledVector(_dir, 4.8 * dt);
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
            dir: new THREE.Vector3(0, -1, 0),
            force: 4,
          });
        }
        break;
      }
    }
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
        entry.fireTimer -= dt;
        if (entry.fireTimer <= 0) {
          entry.fireTimer = entry.outcome === 'vehicle_allied' ? 2.0 : 1.4;
          const target = this.nearestHostileEnemy(v.position, -1, 95);
          if (target) {
            this.ctx.combat.explode(target.center.clone(), {
              radius: entry.outcome === 'vehicle_allied' ? 5.5 : 4.0,
              damage: entry.outcome === 'vehicle_allied' ? 160 : 95,
              team: 'player',
              source: entry.outcome === 'vehicle_allied' ? 'scramble_tank' : 'scramble_aircraft',
              kind: 'rocket',
              scale: 1.0,
            });
          }
        }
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
        const aimPos = tgt && ('alive' in tgt ? tgt.alive : true)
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
          // Destroy the kamikaze aircraft and heavily damage the impacted tank if present.
          v.health = 0;
          v.alive = false;
          if (tgt && 'parts' in tgt && tgt.alive) {
            tgt.health = Math.max(0, tgt.health - 450);
            if (tgt.health <= 0) tgt.alive = false;
          }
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
      else h.position.copy(entry.enemy.center).add(new THREE.Vector3(0, 0.72, 0));
      h.position.y += 0.22;
    } else if (entry.vehicle) {
      h.position.copy(entry.vehicle.center);
      h.position.y += entry.vehicle.def.roof + 0.65;
    }
    h.rotation.y += dt * 6.5;
    h.rotation.z = Math.sin(this.pulseClock * 18) * 0.25;
  }

  /** Live scrambled unit statuses (for `TagHud` badges & overhead subtitle-only lines). */
  readScrambled(): readonly ScrambledStatus[] {
    const out = this.statusList;
    out.length = 0;
    for (const entry of this.active.values()) {
      if (entry.done) continue;
      const headPos = new THREE.Vector3();
      if (entry.enemy) {
        const bone = entry.enemy.char?.bones?.[B.head];
        if (bone) bone.getWorldPosition(headPos);
        else headPos.copy(entry.enemy.center).add(new THREE.Vector3(0, 0.75, 0));
      } else if (entry.vehicle) {
        headPos.copy(entry.vehicle.center);
        headPos.y += entry.vehicle.def.roof + 0.8;
      }
      out.push({
        uid: entry.uid,
        targetKind: entry.targetKind,
        outcome: entry.outcome,
        badge: SCRAMBLE_BADGE[entry.outcome],
        line: entry.line,
        lineRemaining: entry.lineRemaining,
        headPos,
      });
    }
    return out;
  }

  reset(): void {
    for (const entry of this.active.values()) {
      if (entry.enemy) entry.enemy.scriptedNpc = false;
      this.disposeVisuals(entry);
    }
    this.active.clear();
    this.statusList.length = 0;
    this.pulseClock = 0;
  }
}
