/** Puts test bodies in the world and takes them away. Dev only, so it reaches into the concrete enemy classes. */
import * as THREE from 'three';
import type { VehicleKind } from '../campaign/types';
import { ACTIVE } from '../contracts/select';
import { CG, type Ctx } from '../core/contracts';
import type { EnemyId } from '../core/gameplay';
import type { Behaviour } from '../enemies/brain';
import { ENEMIES } from '../enemies/data';
import type { Enemy } from '../enemies/Enemy';
import type { EnemyManager } from '../enemies/EnemyManager';
import { marksFor } from '../enemies/outpost/overtime/marks';
import { TankDropSystem, type TankDropSnapshot } from '../enemies/outpost/overtime/tankDrop';
import { equipFlameTrooper } from '../enemies/outpost/overtime/troops/flameTrooper';
import { VEHICLES } from '../enemies/vehicles';
import { dressMoraleOfficer } from '../enemies/outpost/overtime/troops/moraleOfficer';
import { ELITE_TEAMS, type EliteTeamId } from '../enemies/outpost/elite/plan';
import { ELITE_SPECIALISTS, type EliteSpecialtyId } from '../enemies/outpost/elite/specialistPlan';
import { dressSpecialistBody, spawnSpecialist } from '../enemies/outpost/elite/specialists';
import type { CallInManager } from '../progression/callins/manager';
import type { Objects } from '../world/objects';
import { WALL } from '../world/structures';
import { soldierOf } from '../enemies/outpost/soldier';
import { preloadVariants, putTogether } from '../enemies/outpost/variants';
import { PLAIN, sheetFor } from '../enemies/outpost/variants/plan';
import type { RankLook, VariantId } from '../characters/variants/looks';
import { dressOptic } from '../enemies/outpost/overtime/troops/optic';
import { dressWeaponsTeamMember } from '../enemies/outpost/overtime/troops/weaponsTeam';
import { equipAirLiaison } from '../enemies/outpost/overtime/troops/airLiaison';
import { getStandaloneFrameController, type CapturedFrame } from '../enemies/outpost/overtime/bosses/capturedFrame';
import { ProvostMarshalManager } from '../enemies/outpost/overtime/bosses/provostMarshal';
import { DuelistManager, type Duel } from '../enemies/outpost/overtime/bosses/duel/duelists';
import { BODY, type DuelistId } from '../enemies/outpost/overtime/bosses/duel/numbers';
import type { AiMode } from './settings';
import type { EmplacementKind } from '../vehicles/emplacement';

let queuedEmplacementKind: EmplacementKind = 'mg';

/** Sets which emplacement kind the next `LabSpawner.emplacement()` call places (resets to `'mg'` after use). */
export function setNextEmplacementKind(kind: EmplacementKind): void {
  queuedEmplacementKind = kind;
}

const REACH = 40;
/** Where a spawn goes when the crosshair is on open sky. */
const SKY_DROP = 14;
/** Nothing is placed on top of the player, however close the crosshair is. */
const CLEARANCE = 2.2;
const DRONE_HEIGHT = 2.4;
const PATROL_HALF = 5;
const PATROL_PACE = 0.75;
const TURN_AT = 0.8;
/** A lab vehicle stops this short of where it was spawned, and a chopper comes in at this height. */
const DRIVE_IN = 24;
/** The Lance's column starts this far ahead of the player, and looks this far for the wall that ends it. */
const COLUMN_FROM = 8;
const COLUMN_REACH = 70;
const CHOPPER_HEIGHT = 20;

interface Route {
  a: THREE.Vector3;
  b: THREE.Vector3;
}

const routes = new WeakMap<Enemy, Route>();

/** Back and forth along one line, for testing hits on a moving body. Nothing else: no attacks, no reaction. */
const PATROL: Behaviour = {
  name: 'patrol',
  score: () => 1,
  enter(e) {
    e.mode = 'point';
    e.face = 'move';
    e.pace = PATROL_PACE;
    e.moveTarget.copy(routes.get(e)!.a);
  },
  frame(e) {
    if (Math.hypot(e.moveTarget.x - e.position.x, e.moveTarget.z - e.position.z) > TURN_AT) return;
    const route = routes.get(e)!;
    e.moveTarget.copy(e.moveTarget.equals(route.a) ? route.b : route.a);
  },
};

const NO_BEHAVIOURS: Behaviour[] = [];
const PATROLLING: Behaviour[] = [PATROL];

const _at = new THREE.Vector3();
const _p = new THREE.Vector3();
const _right = new THREE.Vector3();
const _flat = new THREE.Vector3();

export class LabSpawner {
  private readonly enemies: EnemyManager;
  private standaloneDrops: TankDropSystem | null = null;

  constructor(private readonly ctx: Ctx) {
    this.enemies = ctx.enemies as unknown as EnemyManager;
    // The list has the Tallow zombies, whose models only the Crucible loads at boot. Any other map gets them now.
    void this.enemies.preloadTallow?.();
    void this.enemies.preloadOvertime?.();
    void this.enemies.preloadElite?.();
    void preloadVariants(ctx);
  }

  /** Writes where the crosshair lands on the floor, kept clear of walls and of the player, into `out`. */
  private aimPoint(radius: number, out: THREE.Vector3): THREE.Vector3 {
    const { physics, player, world } = this.ctx;
    const hit = physics.raycast(player.eye, player.forward, REACH, CG.World);
    if (hit) out.copy(hit.point).addScaledVector(hit.normal, radius + 0.3);
    else out.set(player.forward.x, 0, player.forward.z).setLength(SKY_DROP).add(player.eye);
    _flat.subVectors(out, player.position).setY(0);
    const away = _flat.length();
    const least = radius + CLEARANCE;
    if (away < least) {
      if (away < 0.01) _flat.set(player.forward.x, 0, player.forward.z);
      _flat.setLength(least);
      out.x = player.position.x + _flat.x;
      out.z = player.position.z + _flat.z;
    }
    const ground = world.nav.groundHeight(out.x, out.y + 1.5, out.z);
    if (!Number.isNaN(ground)) out.y = ground;
    else if (world.nav.nearest(out, 12, _p)) out.copy(_p);
    return out;
  }

  /** Spawns `count` in a line across the view, centred on the crosshair. Returns how many fitted under the cap. */
  atCrosshair(id: EnemyId, ai: AiMode, count: number): number {
    const { player, world } = this.ctx;
    const radius = ENEMIES[id].radius;
    this.aimPoint(radius, _at);
    _right.set(-player.forward.z, 0, player.forward.x).normalize();
    const gap = radius * 2 + 1;
    let placed = 0;
    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) / 2) * gap;
      _p.copy(_at).addScaledVector(_right, offset);
      const ground = world.nav.groundHeight(_p.x, _p.y + 1.5, _p.z);
      if (Number.isNaN(ground)) continue;
      _p.y = ground;
      if (this.place(id, _p, ai)) placed++;
    }
    return placed;
  }

  /**
   * A whole Elite team (enemies/outpost/elite) in two ranks at the crosshair. With the Outpost's rules they come as one squad
   * and a team; on the Test Range they stand and fight with no squad. Returns the bodies that fitted.
   */
  eliteTeam(type: EliteTeamId, ai: AiMode, at?: THREE.Vector3): Enemy[] {
    const { player, world } = this.ctx;
    const base = at ? _at.copy(at) : this.aimPoint(1.2, _at);
    _flat.subVectors(base, player.position).setY(0);
    if (_flat.lengthSq() < 1e-4) _flat.set(player.forward.x, 0, player.forward.z);
    _flat.normalize();
    _right.set(-_flat.z, 0, _flat.x);
    const ids = ELITE_TEAMS[type].members;
    const places = ids.map((_, i) => {
      const rank = Math.floor(i / 3);
      const p = base.clone().addScaledVector(_right, (i % 3 - 1) * 1.9).addScaledVector(_flat, rank * 2);
      const ground = world.nav.groundHeight(p.x, base.y + 1.5, p.z);
      if (!Number.isNaN(ground)) p.y = ground;
      return p;
    });
    const outpost = this.enemies.outpost;
    const men = outpost ? outpost.elite.deploy(type, places) : [];
    if (!outpost) for (let i = 0; i < ids.length; i++) {
      const e = this.place(ids[i]!, places[i]!, ai);
      if (e) men.push(e);
    }
    for (const e of men) {
      e.yaw = Math.atan2(player.position.x - e.position.x, player.position.z - e.position.z);
      if (outpost && ai !== 'on') this.still(e, ai);
    }
    return men;
  }

  /**
   * One Elite specialist (enemies/outpost/elite/specialists.ts), or both men of a crew or pair, at the crosshair. With the
   * Outpost's rules he does his trick; on the Test Range he stands in his kit and fights with no squad.
   */
  eliteSpecialist(kind: EliteSpecialtyId, ai: AiMode, at?: THREE.Vector3): Enemy[] {
    const { player, world } = this.ctx;
    const base = at ? _at.copy(at) : this.aimPoint(1, _at);
    _flat.subVectors(base, player.position).setY(0);
    if (_flat.lengthSq() < 1e-4) _flat.set(player.forward.x, 0, player.forward.z);
    _flat.normalize();
    _right.set(-_flat.z, 0, _flat.x);
    const sheet = ELITE_SPECIALISTS[kind];
    const outpost = this.enemies.outpost;
    let men: Enemy[] = [];
    if (outpost) men = spawnSpecialist(outpost.elite, kind, base.clone(), _right.clone());
    else {
      for (let i = 0; i < sheet.men; i++) {
        const p = base.clone().addScaledVector(_right, (i - (sheet.men - 1) / 2) * 1.4);
        const ground = world.nav.groundHeight(p.x, p.y + 1.5, p.z);
        if (!Number.isNaN(ground)) p.y = ground;
        const e = this.place(sheet.unit, p, ai);
        if (!e) continue;
        dressSpecialistBody(this.ctx, e, kind, i);
        men.push(e);
      }
      if (kind === 'twins' && men.length === 2) this.enemies.linkedPairs.linkEnemies(men[0]!, men[1]!);
    }
    for (const e of men) {
      e.yaw = Math.atan2(player.position.x - e.position.x, player.position.z - e.position.z);
      if (outpost && ai !== 'on') this.still(e, ai);
    }
    return men;
  }

  /** Takes the AI off a body: stood still, or walking its line. */
  private still(e: Enemy, ai: AiMode): void {
    e.attacks = [];
    e.barkAt = Infinity;
    if (ai === 'patrol' && e.id !== 'drone') {
      _right.set(Math.cos(e.yaw), 0, -Math.sin(e.yaw));
      routes.set(e, {
        a: e.position.clone().addScaledVector(_right, PATROL_HALF),
        b: e.position.clone().addScaledVector(_right, -PATROL_HALF),
      });
      e.behaviours = PATROLLING;
      return;
    }
    e.behaviours = NO_BEHAVIOURS;
    e.mode = 'hold';
    e.face = 'lock';
    e.dummy = true;
    if (e.id === 'drone') {
      e.pinned = true;
      e.position.y += DRONE_HEIGHT;
    }
  }

  /** Spawns an Overtime Flame Trooper at the crosshair (built on a `trooper` body). */
  flameTrooper(ai: AiMode, at?: THREE.Vector3): Enemy | null {
    const pos = at ?? this.aimPoint(ENEMIES.trooper.radius, _at);
    const e = this.asTrooper(pos, ai);
    if (!e) return null;
    return equipFlameTrooper(e, this.ctx, ai);
  }

  /** Spawns an Overtime Air Liaison observer at the crosshair (built on a `trooper` body). */
  airLiaison(ai: AiMode, at?: THREE.Vector3): Enemy | null {
    const pos = at ?? this.aimPoint(ENEMIES.trooper.radius, _at);
    const e = this.asTrooper(pos, ai);
    if (!e) return null;
    return equipAirLiaison(e, this.ctx, ai);
  }

  /**
   * Spawns a Linked Pair (Stage 3D): two matching troopers side-by-side at the crosshair (or `at`) linked via
   * `EnemyManager.linkedPairs`, with their steel ear plates and synchronized pulsing neck light strips.
   */
  linkedPair(ai: AiMode, at?: THREE.Vector3): [Enemy, Enemy] | null {
    const { player, world } = this.ctx;
    const radius = ENEMIES.trooper.radius;
    if (at) _at.copy(at);
    else this.aimPoint(radius, _at);
    _right.set(-player.forward.z, 0, player.forward.x);
    if (_right.lengthSq() < 1e-4) _right.set(1, 0, 0);
    else _right.normalize();
    const halfGap = 0.62;
    const positions: THREE.Vector3[] = [];
    for (const side of [-1, 1] as const) {
      const p = _at.clone().addScaledVector(_right, side * halfGap);
      const ground = world.nav.groundHeight(p.x, p.y + 1.5, p.z);
      if (!Number.isNaN(ground)) p.y = ground;
      positions.push(p);
    }
    const a = this.asTrooper(positions[0]!, ai);
    const b = this.asTrooper(positions[1]!, ai);
    if (!a || !b) {
      if (a) this.enemies.withdraw(a);
      if (b) this.enemies.withdraw(b);
      return null;
    }
    this.enemies.linkedPairs.linkEnemies(a, b);
    return [a, b];
  }

  /**
   * Targets for the Quiver: `count` of `id` in a loose arc ahead of the player, 20 to 28 m out and inside the paint cone,
   * so a hold paints them one after another without a sweep. Returns how many stood.
   */
  spread(id: EnemyId, ai: AiMode, count: number): number {
    const { player, world } = this.ctx;
    _flat.set(player.forward.x, 0, player.forward.z).normalize();
    _right.set(-_flat.z, 0, _flat.x);
    let placed = 0;
    for (let i = 0; i < count; i++) {
      const across = count > 1 ? i / (count - 1) - 0.5 : 0;
      // Side by side more than one behind another, so no one stands in the path to the next one's mark.
      const out = 20 + (i % 3) * 4;
      _p.copy(player.position).addScaledVector(_flat, out).addScaledVector(_right, across * out * 0.26);
      const ground = world.nav.groundHeight(_p.x, _p.y + 3, _p.z);
      if (Number.isNaN(ground)) continue;
      _p.y = ground;
      if (this.place(id, _p, ai)) placed++;
    }
    return placed;
  }

  /**
   * Targets for the Lance: `count` of `id` one behind another straight down the crosshair, from 8 m out and `gap` apart, for
   * a beam to go through. With `beside`, every third has a bystander 1.7 m to one side, off the line, for the bursts to
   * reach. The column is closed up to fit the clear floor ahead, and nobody is stood on a step or a block, where a level
   * beam would pass over the rest. Returns how many stood, bystanders included.
   */
  column(id: EnemyId, ai: AiMode, count: number, gap = 1.8, beside = true): number {
    const { physics, player, world } = this.ctx;
    _flat.set(player.forward.x, 0, player.forward.z).normalize();
    _right.set(-_flat.z, 0, _flat.x);
    // Chest height, level: what a beam down the column has to clear.
    _at.copy(player.position);
    _at.y += 1.1;
    const wall = physics.raycast(_at, _flat, COLUMN_REACH, CG.World);
    const room = (wall ? wall.distance : COLUMN_REACH) - COLUMN_FROM - 1.5;
    const step = count > 1 ? Math.min(gap, Math.max(room, 0) / (count - 1)) : 0;
    let placed = 0;
    for (let i = 0; i < count; i++) {
      const sides = beside && i % 3 === 1 ? 2 : 1;
      for (let k = 0; k < sides; k++) {
        _p.copy(player.position).addScaledVector(_flat, COLUMN_FROM + i * step);
        if (k === 1) _p.addScaledVector(_right, i % 2 ? 1.7 : -1.7);
        const ground = world.nav.groundHeight(_p.x, _p.y + 1.5, _p.z);
        if (Number.isNaN(ground) || Math.abs(ground - player.position.y) > 0.4) continue;
        _p.y = ground;
        if (this.place(id, _p, ai)) placed++;
      }
    }
    return placed;
  }

  /**
   * One of `id` at each distance in `fronts`, meters from the eye to the front of its body along the crosshair, every other
   * one 0.35 m to the side so each shows past the last. `backs` turns them all to face away. Returns how many stood.
   */
  reachLine(id: EnemyId, ai: AiMode, fronts: readonly number[], backs: boolean): number {
    const { player, world } = this.ctx;
    _flat.set(player.forward.x, 0, player.forward.z).normalize();
    _right.set(-_flat.z, 0, _flat.x);
    const radius = ENEMIES[id].radius * 0.85;
    let placed = 0;
    for (let i = 0; i < fronts.length; i++) {
      _p.copy(player.position).addScaledVector(_flat, fronts[i]! + radius).addScaledVector(_right, i % 2 === 0 ? 0.35 : -0.35);
      const ground = world.nav.groundHeight(_p.x, _p.y + 3, _p.z);
      if (Number.isNaN(ground)) continue;
      _p.y = ground;
      const e = this.place(id, _p, ai);
      if (!e) continue;
      if (backs) e.yaw += Math.PI;
      placed++;
    }
    return placed;
  }

  /** A trooper who is about to be dressed as something else: never one of the subtypes. */
  private asTrooper(at: THREE.Vector3, ai: AiMode): Enemy | null {
    const variants = this.enemies.outpost?.variants;
    return variants ? variants.asIssued(() => this.place('trooper', at, ai)) : this.place('trooper', at, ai);
  }

  /**
   * One of the regular troops' subtypes (enemies/outpost/variants), or an ordinary man of a given rank, at the crosshair (or `at`).
   * With the Outpost's rules he comes as a squad of one and thinks for himself; on the Test Range he stands and fights.
   */
  variant(id: VariantId, ai: AiMode, at?: THREE.Vector3, rank: RankLook = 'regular', lead?: 'cap' | 'helmet'): Enemy | null {
    const sheet = sheetFor(id);
    const base = sheet?.base ?? (Object.keys(PLAIN) as (keyof typeof PLAIN)[]).find(b => PLAIN[b] === id)!;
    const pos = at ? _at.copy(at) : this.aimPoint(ENEMIES[base].radius, _at);
    const variants = this.enemies.outpost?.variants;
    // A rank is a look here and nothing more, so it is put on by hand.
    if (variants && sheet) {
      variants.force(id);
      return this.place(base, pos, ai);
    }
    const e = variants ? variants.asIssued(() => this.place(base, pos, ai)) : this.place(base, pos, ai);
    if (!e) return null;
    const bare = lead ? lead === 'cap' : rank === 'conscript' || (rank === 'veteran' && e.uid % 2 === 0);
    putTogether(e, id, { rank, helmet: !bare, carrier: rank !== 'conscript' && lead !== 'cap', lead: !!lead }, this.ctx, this.enemies);
    if (ai !== 'on') this.still(e, ai);
    return e;
  }

  place(id: EnemyId, at: THREE.Vector3, ai: AiMode): Enemy | null {
    const e = this.enemies.spawn(id, at);
    if (!e) return null;
    const { player } = this.ctx;
    e.yaw = Math.atan2(player.position.x - at.x, player.position.z - at.z);
    if (ai !== 'on') this.still(e, ai);
    return e;
  }

  /** Off, it sits parked at the crosshair to be shot at. On, it comes from behind the crosshair and drives past the player. */
  vehicle(kind: VehicleKind, ai: AiMode): void {
    const vehicles = this.enemies.vehicles;
    if (!vehicles) return;
    const { player } = this.ctx;
    this.aimPoint(VEHICLES[kind].halfLength, _at);
    if (kind === 'chopper') {
      _p.copy(_at).setY(VEHICLES.chopper.roof + CHOPPER_HEIGHT);
      vehicles.spawnChopper(_p, [_at.clone().setY(CHOPPER_HEIGHT)], null);
      return;
    }
    if (kind === 'transport') {
      _p.copy(_at).add(new THREE.Vector3(45, 22, 0));
      vehicles.spawnTransport(_p, _at.clone(), _at.y + 12, ai === 'on' ? ['trooper', 'gunner', 'trooper', 'trooper'] : [], null);
      return;
    }
    if (kind === 'doorGunner') {
      _p.copy(_at).add(new THREE.Vector3(38, 20, 0));
      vehicles.spawnDoorGunner(_p, _at.clone(), null);
      return;
    }
    _flat.subVectors(_at, player.position).setY(0).normalize();
    this.groundAt(kind, _at, ai, _at.clone().addScaledVector(_flat, -DRIVE_IN));
  }

  /**
   * A ground vehicle at `at`. Off (and patrol), it sits parked and empty to be shot at; on, it is crewed and drives to `stop`.
   * The lab's `vehicle` and The Sandbox's Motor Pool terminal (src/proving) both come here.
   */
  groundAt(kind: 'humvee' | 'truck' | 'tank', at: THREE.Vector3, ai: AiMode, stop: THREE.Vector3): void {
    const vehicles = this.enemies.vehicles;
    if (!vehicles) return;
    const parked = ai !== 'on';
    vehicles.spawnGround(kind, {
      x: at.x, y: at.y, z: at.z, route: parked ? [] : [{ x: stop.x, z: stop.z, hold: 0 }], tag: null,
      crew: parked ? [] : ['trooper', 'gunner', 'trooper'], crewTag: null, holds: false, holdYaw: NaN, parked,
    });
  }

  /** Returns the active Overtime TankDropSystem if Overtime is running, or a standalone lab instance. */
  tankDropSystem(): TankDropSystem | null {
    if (!this.enemies.vehicles) return null;
    const waves = this.ctx.waves as unknown as { overtime?: boolean; overtimeLoop?: { tankDrops: TankDropSystem } };
    if (waves?.overtime && waves.overtimeLoop?.tankDrops) return waves.overtimeLoop.tankDrops;
    this.standaloneDrops ??= new TankDropSystem(this.ctx, this.enemies, null, marksFor(ACTIVE.map));
    return this.standaloneDrops;
  }

  /**
   * Triggers a Stage 7A Tank Drop by Parachute. On Kill House / The Office, uses `marksFor(map).pads[padIndex ?? 0]`.
   * On Test Range (no map pads), drops onto the ground under the crosshair facing the player.
   */
  tankDrop(padIndex?: number): TankDropSnapshot | null {
    const sys = this.tankDropSystem();
    if (!sys) return null;
    const marks = marksFor(ACTIVE.map);
    if (marks && marks.pads.length > 0) {
      const idx = Math.max(0, Math.min(padIndex ?? 0, marks.pads.length - 1));
      return sys.triggerDrop({ padIndex: idx });
    }
    const { player } = this.ctx;
    this.aimPoint(4.5, _at);
    const yaw = Math.atan2(_at.x - player.position.x, _at.z - player.position.z);
    return sys.triggerDrop({
      pad: { id: 'range-drop', level: 'ground', x: _at.x, y: _at.y, z: _at.z, yaw, label: 'TEST RANGE' },
    });
  }

  /** Advances the standalone lab TankDropSystem (only when Overtime isn't already ticking its own). */
  updateTankDrops(dt: number): void {
    this.standaloneDrops?.update(dt);
  }

  /** Spawns a player-driveable vehicle right under the crosshair facing away from the player. */
  driveable(id: import('../vehicles/drive').DriveVehicleId): void {
    const { player, progression } = this.ctx;
    const driveables = (progression as unknown as { callInsManager: CallInManager }).callInsManager.driveables;
    this.aimPoint(3.4, _at);
    const yaw = Math.atan2(player.forward.x, player.forward.z);
    driveables.spawn(id, _at.clone(), yaw);
  }

  /** Deploys (or redeploys at full HP) the autonomous TIAMAT boss ally at the crosshair, facing the player. */
  tiamat(): void {
    const { player, progression } = this.ctx;
    void this.ctx.characters?.load?.(['tiamat']).catch(() => {});
    const tiamat = (progression as unknown as { callInsManager: CallInManager }).callInsManager.tiamat;
    this.aimPoint(1.8, _at);
    const yaw = Math.atan2(player.position.x - _at.x, player.position.z - _at.z);
    tiamat.deploy(_at.clone(), yaw);
  }

  /** Places an Overtime Optic spotter at the crosshair (or `at`), dressed and enlisted when Outpost is active. */
  optic(ai: AiMode, at?: THREE.Vector3): Enemy | null {
    const pos = at ? _at.copy(at) : this.aimPoint(ENEMIES.trooper.radius, _at);
    const e = this.asTrooper(pos, ai);
    if (!e) return null;
    const outpost = this.enemies.outpost;
    const s = outpost ? soldierOf(e) : null;
    if (outpost && s) {
      outpost.optic.enlist(s);
    } else {
      dressOptic(e, this.ctx);
    }
    return e;
  }

  /** Spawns an Overtime Morale Officer at the crosshair (dresses him on Test Range, and enlists his aura/speeches in Outpost). */
  moraleOfficer(ai: AiMode): Enemy | null {
    this.aimPoint(ENEMIES.trooper.radius, _at);
    const e = this.asTrooper(_at, ai);
    if (!e) return null;
    const outpost = this.enemies.outpost;
    if (outpost) {
      const s = outpost.soldierOf(e);
      if (s) outpost.moraleOfficers.enlist(s);
      else dressMoraleOfficer(e, this.ctx);
    } else {
      dressMoraleOfficer(e, this.ctx);
    }
    return e;
  }

  /** Places an Overtime two-man Weapons Team (Gunner + Loader) at the crosshair (or `at`). */
  weaponsTeam(ai: AiMode, at?: THREE.Vector3): [Enemy, Enemy] | null {
    const { player, world } = this.ctx;
    const base = at ? _at.copy(at) : this.aimPoint(ENEMIES.trooper.radius, _at);
    _right.set(-player.forward.z, 0, player.forward.x);
    if (_right.lengthSq() < 1e-4) _right.set(1, 0, 0);
    else _right.normalize();

    const gPos = base.clone().addScaledVector(_right, -0.7);
    const lPos = base.clone().addScaledVector(_right, 0.7);
    const gGround = world.nav.groundHeight(gPos.x, gPos.y + 1.5, gPos.z);
    if (!Number.isNaN(gGround)) gPos.y = gGround;
    const lGround = world.nav.groundHeight(lPos.x, lPos.y + 1.5, lPos.z);
    if (!Number.isNaN(lGround)) lPos.y = lGround;

    const gunner = this.asTrooper(gPos, ai);
    const loader = this.asTrooper(lPos, ai);
    if (!gunner || !loader) return null;

    const outpost = this.enemies.outpost;
    const gs = outpost ? soldierOf(gunner) : null;
    const ls = outpost ? soldierOf(loader) : null;
    if (outpost && gs && ls && ai === 'on') {
      outpost.weaponsTeam.enlist(gs);
      outpost.weaponsTeam.enlist(ls);
    } else {
      dressWeaponsTeamMember(gunner, 'gunner', this.ctx, true);
      dressWeaponsTeamMember(loader, 'loader', this.ctx, true);
    }
    return [gunner, loader];
  }

  /** Spawns Item 9, the Overtime cyborg (Stage 3F), at the crosshair (or `at`). */
  item9(ai: AiMode, at?: THREE.Vector3): Enemy | null {
    const pos = at ? _at.copy(at) : this.aimPoint(0.45, _at);
    const e = this.enemies.item9.spawn(pos, 'gate', { allowMultiple: true });
    if (!e) return null;
    const { player } = this.ctx;
    e.yaw = Math.atan2(player.position.x - pos.x, player.position.z - pos.z);
    if (ai === 'on') return e;
    e.attacks = [];
    e.barkAt = Infinity;
    if (ai === 'patrol') {
      _right.set(Math.cos(e.yaw), 0, -Math.sin(e.yaw));
      routes.set(e, {
        a: pos.clone().addScaledVector(_right, PATROL_HALF),
        b: pos.clone().addScaledVector(_right, -PATROL_HALF),
      });
      e.behaviours = PATROLLING;
      return e;
    }
    e.behaviours = NO_BEHAVIOURS;
    e.mode = 'hold';
    e.face = 'lock';
    e.dummy = true;
    return e;
  }

  /** Spawns an Overtime Captured Frame boss (Warrant Officer Rook) at the crosshair (or `at`). */
  capturedFrame(ai: AiMode, at?: THREE.Vector3, ordinal = 1): CapturedFrame {
    const { player } = this.ctx;
    const pos = at ? _at.copy(at) : this.aimPoint(3.5, _at);
    // StandIn faces -Z at yaw 0: yaw pointing toward the player is atan2(pos.x - player.x, pos.z - player.z).
    const yaw = Math.atan2(pos.x - player.position.x, pos.z - player.position.z);
    const ctrl = getStandaloneFrameController(this.ctx, this.enemies);
    // The centre of the range is a clear floor between the low walls and ramps. Use all of it for a duel.
    if (ACTIVE.map === 'range' && this.ctx.progression.pilotedWalker && Math.hypot(pos.x, pos.z) <= 11 && pos.y < 0.5) {
      const f = ctrl.spawnLab({ id: 'range-centre', level: 'ground', x: 0, y: 0, z: 0, radius: 13 }, yaw, ordinal, ai === 'on');
      f.position.set(pos.x, 0, pos.z);
      f.update(0);
      return f;
    }
    return ctrl.spawnLab({ x: pos.x, y: pos.y, z: pos.z }, yaw, ordinal, ai === 'on');
  }

  private provostMgr: ProvostMarshalManager | null = null;

  /** Spawns Overtime Boss 2: The Provost Marshal (+ MP shield detail) at the crosshair (or `at`). */
  provostMarshal(ai: AiMode, at?: THREE.Vector3, withDetail = true): Enemy | null {
    const pos = at ? _at.copy(at) : this.aimPoint(ENEMIES.trooper.radius, _at);
    const outpost = this.enemies.outpost as unknown as { overtime?: { provost?: ProvostMarshalManager } } | null;
    if (outpost?.overtime?.provost) {
      return outpost.overtime.provost.spawnAt(pos, 1, withDetail, ai === 'on');
    }
    if (!this.provostMgr) {
      this.provostMgr = new ProvostMarshalManager(this.ctx, this.enemies.outpost, this.enemies);
    }
    return this.provostMgr.spawnAt(pos, 1, withDetail, ai === 'on');
  }

  private duelMgr: DuelistManager | null = null;

  /** One of Overtime's two swordsmen (docs/notes/duelists.md) at the crosshair (or `at`). */
  duelist(id: DuelistId, ai: AiMode, at?: THREE.Vector3): Duel | null {
    const pos = at ? _at.copy(at) : this.aimPoint(0.75, _at);
    const waves = this.enemies.outpost?.waves;
    if (waves?.overtime) return waves.overtimeLoop.duelists.spawnAt(id, pos, ai === 'on');
    const mgr = (this.duelMgr ??= new DuelistManager(this.ctx, this.enemies.outpost, this.enemies));
    const duel = mgr.spawnAt(id, pos, ai === 'on');
    if (duel || at) return duel;
    // His body is still on its way in from the disk: he comes when it has.
    const spot = pos.clone();
    void this.ctx.characters.load?.([BODY[id]]).then(() => mgr.spawnAt(id, spot, ai === 'on'));
    return null;
  }

  /** Ticks standalone Test Range bosses (when Outpost OvertimeLoop is not running). */
  update(dt: number): void {
    this.duelMgr?.update(dt);
    if (this.provostMgr && !this.enemies.outpost) {
      this.provostMgr.update(dt);
    }
  }

  /** An emplacement on the floor under the crosshair, facing away from the player. Pressed again on an MG, it goes up a level. */
  emplacement(kind?: EmplacementKind): void {
    const chosen = kind ?? queuedEmplacementKind;
    queuedEmplacementKind = 'mg';
    const { player, progression } = this.ctx;
    const guns = (progression as unknown as { callInsManager: CallInManager }).callInsManager.emplacements;
    this.aimPoint(1.2, _at);
    if (chosen === 'mg') {
      const near = guns.all.find(e => e.kind === 'mg' && e.spec.pos.distanceTo(_at) < 1.5);
      if (near) {
        near.upgrade(near.levelNumber % 3 + 1);
        return;
      }
      guns.place({ kind: 'mg', pos: _at.clone(), yaw: Math.atan2(-player.forward.x, -player.forward.z), arc: 1 });
      return;
    }
    guns.place({ kind: chosen, pos: _at.clone(), yaw: Math.atan2(-player.forward.x, -player.forward.z) });
  }

  /** A wall segment across the crosshair, its face to the player. Blasts wear it like any on the map. */
  wall(): void {
    const f = this.ctx.player.forward;
    this.aimPoint(0.6, _at);
    (this.ctx.world.objects as Objects).walls.place({ kind: 'wall', x: _at.x, y: _at.y, z: _at.z, yaw: Math.atan2(-f.x, -f.z), length: WALL.segment });
  }

  killAll(): void {
    this.enemies.killAll('lab');
  }

  /** Corpses, limbs, chunks, blood and plate debris. The living are left alone. */
  clearBodies(): void {
    const { gore, render } = this.ctx;
    gore.clear();
    render.decals.clear();
    this.enemies.debris.clear();
  }
}
