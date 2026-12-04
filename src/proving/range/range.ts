/**
 * The Range terminal's world side (kiosk #5, docs/notes/proving-ground.md, "Range"): the hit readout, stand-still dummies, rail
 * targets, squads at a distance, the player's guns on the hex pads and enemy fortifications on the emplacement pads, and Clear
 * range. One per page (`rangeFor`), made when the Sandbox's terminals come up, so the readout counts from the first shot.
 *
 * It runs once a frame from the physics pre-step (`ctx.physics.preStep`, the first sub-step of each frame), so nothing in
 * src/proving/controller.ts has to call it. Clocks are `ctx.time` only. Nothing in the frame allocates.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import type { EnemyId } from '../../core/gameplay';
import { ACTIVE } from '../../contracts/select';
import type { Behaviour } from '../../enemies/brain';
import { ENEMIES } from '../../enemies/data';
import type { Enemy } from '../../enemies/Enemy';
import type { EnemyManager } from '../../enemies/EnemyManager';
import { ARMOUR } from '../../enemies/wounds/armour';
import type { AiMode } from '../../lab/settings';
import type { Emplacement, EmplacementKind } from '../../vehicles/emplacement';
import { WEAPONS } from '../../weapons/data';
import { Fortifications, FORT_LABEL, GUN_LABEL, playerGuns, removeEmplacement, type FortKind } from './equipment';
import {
  dummySlot, evictions, FACE_FIRING_LINE, FORT_PADS, fortPadMetres, GUN_PAD_LANES, GUN_PAD_TOP, gunPadAt, GUN_YAW_DOWNRANGE,
  inRangeArea, laneSpot, RAIL_SPEEDS, railRun, railZ, RANGE_CAPS, squadSpots, type Formation, type RailRun, type RailSpeed,
} from './layout';
import { RangeScreens } from './screen';
import { SledModel, SLED_DECK } from './sled';
import { RangeStats, sourceLabel, zoneOf } from './stats';

/** Stand-still dummies: a plain trooper, the same in a plate carrier and helmet (as Endless Humans' riflemen wear), a Brute. */
export type TargetKind = 'plain' | 'armoured' | 'heavy';
export const TARGETS: Readonly<Record<TargetKind, { id: EnemyId; name: string; line: string }>> = {
  plain: { id: 'trooper', name: 'Unarmoured', line: `Trooper, ${ENEMIES.trooper.hp} HP, nothing on` },
  armoured: { id: 'trooper', name: 'Armoured', line: `Trooper, ${ENEMIES.trooper.hp} HP, plate carrier and helmet` },
  heavy: { id: 'brute', name: 'Heavy', line: `Brute, ${ENEMIES.brute.hp} HP, steel plate front, back, head and arms` },
};

/** Walking squads pace this far either side of where they were put, at this share of their speed (the lab's patrol). */
const PATROL_HALF = 5;
const PATROL_PACE = 0.75;
const TURN_AT = 0.8;
/** At most this much world time is run in one frame by the fortifications (a hitch must not fire a salvo). */
const MOST_DT = 0.25;

interface Owned {
  e: Enemy;
  uid: number;
}

interface Dummy extends Owned {
  lane: number;
  metres: number;
  side: number;
}

interface Sled {
  readonly group: THREE.Group;
  run: RailRun;
  speed: number;
  t0: number;
  /** The issued target stays owned by this sled even if it is knocked off the deck alive. */
  rider: Owned | null;
}

const _p = new THREE.Vector3();

// The rail riders and the walkers: behaviours that look up their sled or route here.
const riders = new WeakMap<Enemy, Sled>();
const routes = new WeakMap<Enemy, { a: THREE.Vector3; b: THREE.Vector3 }>();

/** A rider stands on its carriage's deck, wherever the carriage is this frame. Off the carriage (it lost its legs), it is let be. */
const RIDE: Behaviour = {
  name: 'range_ride',
  score: () => 1,
  frame(e, w) {
    const s = riders.get(e);
    if (!s || !e.pinned) return;
    e.position.set(s.run.x, SLED_DECK, railZ(s.run, s.speed, w.ctx.time.elapsed - s.t0));
  },
};

const PATROL: Behaviour = {
  name: 'range_patrol',
  score: () => 1,
  enter(e) {
    e.mode = 'point';
    e.face = 'move';
    e.pace = PATROL_PACE;
    e.moveTarget.copy(routes.get(e)!.a);
  },
  frame(e) {
    if (Math.hypot(e.moveTarget.x - e.position.x, e.moveTarget.z - e.position.z) > TURN_AT) return;
    const r = routes.get(e)!;
    e.moveTarget.copy(e.moveTarget.equals(r.a) ? r.b : r.a);
  },
};

const RIDING: Behaviour[] = [RIDE];
const PATROLLING: Behaviour[] = [PATROL];
const NONE: Behaviour[] = [];

export class RangeControl {
  readonly stats = new RangeStats();
  readonly screens: RangeScreens | null;
  readonly forts: Fortifications;
  private readonly dummies: Dummy[] = [];
  private readonly squad: Owned[] = [];
  private readonly sleds: Sled[] = [];
  /** The player's gun on each hex pad (lanes 2, 4, 6), in that order. */
  readonly guns: (Emplacement | null)[] = GUN_PAD_LANES.map(() => null);
  private sledModel: SledModel | null = null;
  private lastFrame = -1;
  private lastElapsed = 0;
  private readonly labels = new Map<string, string>();
  /** Frames run (proofs: the hook is alive). */
  frames = 0;

  constructor(private readonly ctx: Ctx) {
    this.screens = typeof document !== 'undefined' ? new RangeScreens(ctx, this.stats) : null;
    this.forts = new Fortifications(ctx, FORT_PADS.length);
    ctx.events.on('weapon:fired', () => this.stats.onShot());
    ctx.events.on('enemy:hit', ev => {
      const e = ev.enemy;
      const d = ev.damage;
      if (!d || d.source === 'lab' || !inRangeArea(e.position.x, e.position.z)) return;
      const at = d.point;
      const distance = at ? this.ctx.player.eye.distanceTo(at) : 0;
      const zone = zoneOf(d.region, ev.result.armour, ev.result.headshot);
      this.stats.onHit(e.uid, ctx.time.elapsed, ev.result.dealt, zone, ev.result.armour ?? null, distance, this.label(d.source));
    });
    ctx.events.on('enemy:killed', ev => {
      if (!inRangeArea(ev.enemy.position.x, ev.enemy.position.z)) return;
      this.stats.onKill(ev.enemy.uid, ctx.time.elapsed, this.label(ev.damage?.source ?? ''), ev.distance);
    });
    ctx.events.on('run:start', () => this.reset());
    ctx.physics.preStep.add(this.step);
  }

  private get enemies(): EnemyManager {
    return this.ctx.enemies as unknown as EnemyManager;
  }

  private label(source: string): string {
    let l = this.labels.get(source);
    if (l === undefined) {
      l = sourceLabel(source, WEAPONS as unknown as Record<string, { name?: string }>);
      this.labels.set(source, l);
    }
    return l;
  }

  // --- The frame ------------------------------------------------------------------------------------------------

  /** Once a frame (the first physics sub-step of it): carriages, fortifications, the screens. */
  private readonly step = (): void => {
    const t = this.ctx.time;
    if (t.frame === this.lastFrame) return;
    this.lastFrame = t.frame;
    if (ACTIVE.def.id !== 'proving_ground') return;
    const now = t.elapsed;
    const dt = Math.min(MOST_DT, Math.max(0, now - this.lastElapsed));
    this.lastElapsed = now;
    this.frames++;
    for (const s of this.sleds) {
      s.group.position.set(s.run.x, 0, railZ(s.run, s.speed, now - s.t0));
      if (s.rider && !this.standing(s.rider)) s.rider = null;
    }
    this.forts.update(dt);
    this.screens?.update(now);
  };

  // --- Enemies ----------------------------------------------------------------------------------------------------

  /** True while `o` is the same living body that was placed (a pooled body that came back as another enemy is not). */
  private standing(o: Owned): boolean {
    return o.e.alive && o.e.uid === o.uid;
  }

  private spawn(id: EnemyId, x: number, z: number, y?: number): Enemy | null {
    const gy = y ?? this.ctx.world.nav.groundHeight(x, 3, z);
    _p.set(x, Number.isFinite(gy) ? gy : 0, z);
    return this.enemies.spawn(id, _p);
  }

  /** The lab's AI modes (lab/spawn.ts `place`): off stands facing the firing line, walking paces across the lane, on is itself. */
  private brief(e: Enemy, ai: AiMode): void {
    if (ai === 'on') {
      e.yaw = Math.atan2(this.ctx.player.position.x - e.position.x, this.ctx.player.position.z - e.position.z);
      return;
    }
    e.attacks = [];
    e.barkAt = Infinity;
    e.yaw = FACE_FIRING_LINE;
    if (ai === 'patrol') {
      // Across the lane (north and south), facing the way it walks.
      routes.set(e, { a: e.position.clone().setZ(e.position.z - PATROL_HALF), b: e.position.clone().setZ(e.position.z + PATROL_HALF) });
      e.behaviours = PATROLLING;
      return;
    }
    e.behaviours = NONE;
    e.mode = 'hold';
    e.face = 'lock';
    e.dummy = true;
  }

  /** Plate carrier and helmet on a trooper, as Endless Humans fits a rifleman. Skipped on a body pooled with other plates. */
  private armour(e: Enemy): boolean {
    const specs = ARMOUR.rifle;
    const cached = (this.enemies as unknown as { plateMeshes?: Map<object, unknown[]> }).plateMeshes?.get(e.char);
    if (cached && cached.length !== specs.length) return false;
    this.enemies.fitPlates(e, specs);
    return true;
  }

  private prune<T extends Owned>(list: T[]): void {
    for (let i = list.length - 1; i >= 0; i--) if (!this.standing(list[i]!)) list.splice(i, 1);
  }

  private retire(o: Owned): void {
    if (this.standing(o)) this.enemies.despawn(o.e);
  }

  /** How many of each the terminal has out now. */
  counts(): { dummies: number; riders: number; sleds: number; squad: number; guns: number; forts: number } {
    this.prune(this.dummies);
    this.prune(this.squad);
    let riders = 0;
    for (const s of this.sleds) if (s.rider?.e.pinned && this.standing(s.rider)) riders++;
    let guns = 0;
    for (const g of this.guns) if (g) guns++;
    return { dummies: this.dummies.length, riders, sleds: this.sleds.length, squad: this.squad.length, guns, forts: this.forts.count };
  }

  /** A stand-still dummy of `kind` in `lane` at `metres`, beside any already there. Returns the status line. */
  placeDummy(kind: TargetKind, lane: number, metres: number): { ok: boolean; text: string } {
    this.prune(this.dummies);
    for (let n = evictions(this.dummies.length, 1, RANGE_CAPS.dummies); n > 0; n--) this.retire(this.dummies.shift()!);
    const taken: number[] = [];
    for (const d of this.dummies) if (d.lane === lane && d.metres === metres) taken.push(d.side);
    const side = dummySlot(taken);
    const spot = laneSpot(lane, metres, { x: 0, z: 0 });
    const def = TARGETS[kind];
    const e = this.spawn(def.id, spot.x, spot.z + side);
    if (!e) return { ok: false, text: 'Requisition refused: the site is at its limit of 72 hostiles. Clear something first.' };
    this.brief(e, 'off');
    const plated = kind !== 'armoured' || this.armour(e);
    this.dummies.push({ e, uid: e.uid, lane, metres, side });
    return {
      ok: true,
      text: plated
        ? `${def.name} dummy at ${metres} m, lane ${lane}. ${this.dummies.length} of ${RANGE_CAPS.dummies} standing.`
        : `Dummy at ${metres} m, lane ${lane}, but the armoury had no carrier in its size. Try again.`,
    };
  }

  /** A carriage on rail `rail` (0: 75 m, 1: 250 m) running across `lane` at `speed`, carrying a `kind` target. */
  placeRail(rail: number, lane: number, speed: RailSpeed, kind: TargetKind): { ok: boolean; text: string } {
    this.sledModel ??= new SledModel(this.ctx);
    const run = railRun(rail, lane);
    const mine = this.sleds.filter(s => s.run.rail === rail);
    // Past the cap on this rail, the oldest carriage on it goes (with its target).
    if (evictions(mine.length, 1, RANGE_CAPS.railTargetsPerRail) > 0) this.removeSled(mine[0]!);
    const now = this.ctx.time.elapsed;
    const group = this.sledModel.make();
    group.position.set(run.x, 0, run.z0);
    this.ctx.render.scene.add(group);
    const sled: Sled = { group, run, speed: RAIL_SPEEDS[speed], t0: now, rider: null };
    this.sleds.push(sled);
    const def = TARGETS[kind];
    const e = this.spawn(def.id, run.x, run.z0, SLED_DECK);
    if (!e) return { ok: false, text: 'Carriage issued, but the site is at its limit of 72 hostiles: it runs empty.' };
    this.brief(e, 'off');
    if (kind === 'armoured') this.armour(e);
    e.pinned = true;
    e.behaviours = RIDING;
    riders.set(e, sled);
    sled.rider = { e, uid: e.uid };
    return { ok: true, text: `${def.name} target on the ${run.metres} m rail, lane ${lane}, at ${RAIL_SPEEDS[speed]} m/s.` };
  }

  private removeSled(s: Sled): void {
    if (s.rider) this.retire(s.rider);
    s.group.removeFromParent();
    const i = this.sleds.indexOf(s);
    if (i >= 0) this.sleds.splice(i, 1);
  }

  /** `n` (4 to 8) of `id` in `lane` at `metres`, in `formation`, with an AI mode. Returns the status line. */
  placeSquad(id: EnemyId, n: number, lane: number, metres: number, formation: Formation, ai: AiMode): { ok: boolean; text: string } {
    this.prune(this.squad);
    for (let k = evictions(this.squad.length, n, RANGE_CAPS.squadSoldiers); k > 0; k--) this.retire(this.squad.shift()!);
    let placed = 0;
    for (const spot of squadSpots(lane, metres, formation, n)) {
      const e = this.spawn(id, spot.x, spot.z);
      if (!e) continue;
      this.brief(e, ai);
      this.squad.push({ e, uid: e.uid });
      placed++;
    }
    if (placed === 0) return { ok: false, text: 'Requisition refused: the site is at its limit of 72 hostiles.' };
    return { ok: true, text: `${placed} ${ENEMIES[id].name.toLowerCase()}${placed === 1 ? '' : 's'} at ${metres} m, lane ${lane}, ${formation}.` };
  }

  // --- Guns and fortifications ----------------------------------------------------------------------------------------

  /** `kind` on the hex pad of lane `lane` (2, 4 or 6), ready to man with E. Whatever was there goes, unless someone is on it. */
  placeGun(lane: number, kind: EmplacementKind): { ok: boolean; text: string } {
    const i = GUN_PAD_LANES.indexOf(lane);
    const guns = playerGuns(this.ctx);
    if (i < 0 || !guns) return { ok: false, text: 'Gun pads offline.' };
    const old = this.guns[i];
    if (old?.occupant === 'player') return { ok: false, text: 'Refused: you are on that gun. Step off it first.' };
    if (old) removeEmplacement(this.ctx, guns, old);
    const [x, , z] = gunPadAt(lane);
    this.guns[i] = guns.place({ kind, pos: new THREE.Vector3(x, GUN_PAD_TOP, z), yaw: GUN_YAW_DOWNRANGE });
    return { ok: true, text: `${GUN_LABEL[kind]} mounted on lane ${lane}'s pad. Stand behind it and press E.` };
  }

  removeGun(lane: number): { ok: boolean; text: string } {
    const i = GUN_PAD_LANES.indexOf(lane);
    const guns = playerGuns(this.ctx);
    const old = i >= 0 ? this.guns[i] : null;
    if (!old || !guns) return { ok: true, text: 'Nothing on that pad.' };
    if (old.occupant === 'player') return { ok: false, text: 'Refused: you are on that gun. Step off it first.' };
    removeEmplacement(this.ctx, guns, old);
    this.guns[i] = null;
    return { ok: true, text: `Lane ${lane}'s pad cleared.` };
  }

  /** A fortification on pad `i` (0: 150 m, 1: 300 m), facing the firing line, live or holding fire. */
  placeFort(i: number, kind: FortKind, live: boolean): { ok: boolean; text: string } {
    const pad = FORT_PADS[i];
    if (!pad) return { ok: false, text: 'No such pad.' };
    const gy = this.ctx.world.nav.groundHeight(pad.at[0], 3, pad.at[2]);
    this.forts.place(i, kind, [pad.at[0], Number.isFinite(gy) ? gy : 0, pad.at[2]], FACE_FIRING_LINE, live);
    return { ok: true, text: `${FORT_LABEL[kind]} on the ${fortPadMetres(i)} m pad, ${live ? 'live' : 'holding fire'}.` };
  }

  setFortLive(i: number, live: boolean): void {
    this.forts.setLive(i, live);
  }

  removeFort(i: number): void {
    this.forts.remove(i);
  }

  // --- Clearing ---------------------------------------------------------------------------------------------------

  /**
   * Everything this terminal placed goes: the living dummies, rail targets and squads (quietly, no kills scored), the carriages,
   * the guns on the pads (anyone on one is put off it) and the fortifications with their shells in the air. Then corpses, limbs,
   * blood and debris are swept, site-wide, as Settings' "Clear bodies" does. Returns how many things went.
   */
  clear(silent = false): number {
    let n = 0;
    for (const o of [...this.dummies, ...this.squad]) {
      if (!this.standing(o)) continue;
      this.retire(o);
      n++;
    }
    this.dummies.length = 0;
    this.squad.length = 0;
    while (this.sleds.length) {
      this.removeSled(this.sleds[0]!);
      n++;
    }
    const guns = playerGuns(this.ctx);
    for (let i = 0; i < this.guns.length; i++) {
      const g = this.guns[i];
      if (!g) continue;
      if (guns) removeEmplacement(this.ctx, guns, g);
      this.guns[i] = null;
      n++;
    }
    n += this.forts.count;
    this.forts.clear();
    const { gore, render } = this.ctx;
    gore.clear();
    render.decals.clear();
    this.enemies.debris?.clear();
    if (!silent) this.ctx.audio?.play?.('proving_range_clear');
    return n;
  }

  /** A new run: the enemies were already reset by the game, so only the records, carriages, guns and sites go. */
  private reset(): void {
    this.dummies.length = 0;
    this.squad.length = 0;
    for (const s of this.sleds) {
      s.rider = null;
      s.group.removeFromParent();
    }
    this.sleds.length = 0;
    const guns = playerGuns(this.ctx);
    for (let i = 0; i < this.guns.length; i++) {
      const g = this.guns[i];
      if (g && guns) removeEmplacement(this.ctx, guns, g);
      this.guns[i] = null;
    }
    this.forts.clear();
    this.stats.reset();
  }

  /** Where each carriage is and whom it carries (proofs). */
  sledState(): { rail: number; z: number; z0: number; z1: number; speed: number; rider: boolean }[] {
    return this.sleds.map(s => ({ rail: s.run.rail, z: s.group.position.z, z0: s.run.z0, z1: s.run.z1, speed: s.speed, rider: !!s.rider?.e.pinned && this.standing(s.rider) }));
  }

  /** The enemies this terminal placed and still alive, including targets knocked off a sled (proofs). */
  placed(): Enemy[] {
    const out: Enemy[] = [];
    for (const d of this.dummies) if (this.standing(d)) out.push(d.e);
    for (const s of this.squad) if (this.standing(s)) out.push(s.e);
    for (const s of this.sleds) if (s.rider && this.standing(s.rider)) out.push(s.rider.e);
    return out;
  }

  /** The squad now out (proofs). */
  squadNow(): Enemy[] {
    this.prune(this.squad);
    return this.squad.map(s => s.e);
  }
}

const instances = new WeakMap<Ctx, RangeControl>();

/** The one `RangeControl` for this game. */
export function rangeFor(ctx: Ctx): RangeControl {
  let r = instances.get(ctx);
  if (!r) {
    r = new RangeControl(ctx);
    instances.set(ctx, r);
    if (typeof window !== 'undefined') (window as unknown as { __range: RangeControl }).__range = r;
  }
  return r;
}

/** Returns the RangeControl for `ctx` if already initialized, or null without creating one. */
export function peekRange(ctx: Ctx): RangeControl | null {
  return instances.get(ctx) ?? null;
}
