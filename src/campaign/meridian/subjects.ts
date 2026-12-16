import { Vector3 } from 'three';
import type { Ctx } from '../../core/contracts';
import type { Enemy } from '../../enemies/Enemy';
import type { EnemyManager } from '../../enemies/EnemyManager';
import { pose, soldierOf, type Soldier } from '../../enemies/outpost/soldier';
import { TOWN_SUBJECTS } from '../../world/map/annex/plan';
import type { DrillId } from './course';

type Spot = readonly [number, number];
type Role = 'held' | 'plated' | 'live' | 'witness' | 'reserve';
const ring: Spot[] = Array.from({ length: 8 }, (_, i) => [Math.sin(i * Math.PI / 4) * 6, -261 - Math.cos(i * Math.PI / 4) * 6]);
const line: Spot[] = [[0, -221]];
const plate: Spot[] = [[0, -215]];
const spar: Spot[] = [[0, -181]];
const formation: Spot[] = [[-4, -249], [0, -250], [4, -249]];
const fleet: Spot[] = [[84, -250], [88, -251], [92, -250], [80, -253], [96, -253]];
const witness: Spot[] = [[0, -290]];
const group: Partial<Record<DrillId, Spot[]>> = {
  spring: [[0, -161]], plunge: [[-30, -117]], kick: spar, roundhouse: spar, sweep: spar, knee: spar, tackle: spar, airkick: spar, dashkick: spar,
  blade: spar, guard: [[0, -193]], parry: [[0, -193]], iaido: spar, claymore: spar, energy: spar,
  lane: line, fire: line, switch: [[0, -216]], armour: plate, ap: plate, grenade: [[-3, -230], [0, -230], [3, -230]],
  sonar: formation, thermal: formation, focus: [[-7, -244], [7, -244]], kata: ring,
  surrender: [[-3, -291], [3, -291]], question: witness, release: witness, capture: [[3, -291]], execution: [[-3, -291]],
  field: [[-5, -294], [4, -295], [1, -301]], mount: [[-4, -329], [0, -329], [4, -329]],
  gunner: [[84, -132], [92, -132]], aegis: [[86, -84], [90, -84]], fists: [[88, -218]], arms: fleet, pod: fleet,
  airstrike: [[85, -294], [88, -290], [91, -294]],
};

/** Captive validity is local to the task. A stray 'secured' from a previous drone must never complete a later exercise. */
export function usable(s: Soldier, id: DrillId): boolean {
  if (!s.e.alive || s.released || s.downed || s.e.downed || s.fake) return false;
  if (s.cuffed) return id === 'capture';
  return s.surrendered && s.fate === 'surrender' && (id !== 'release' || s.questioned);
}

function protect(s: Soldier, now: number): void {
  s.surrenderedAt = s.watchedAt = now;
  s.judgeAt = now + 2;
  const injury = s.injuries;
  if (injury.bleed > 0 || injury.condition === 'mortal') {
    injury.dressAll();
    injury.bleed = 0;
    injury.bleedsOutAt = injury.mortalUntil = Infinity;
    if (injury.condition === 'mortal') injury.condition = 'wounded';
    injury.stabilised = true;
  }
}

/** Holds only the current exercise's actors. Enemies are pooled, so retain both identity and generation. */
export class Subjects {
  private readonly actors = new Map<number, Enemy>();
  private reserve = -1;
  private retry = 0;
  private waiting = 0;
  private secured = false;
  private hadPatrol = false;
  private id: DrillId = 'intake';
  private readonly manager: EnemyManager;

  constructor(private readonly ctx: Ctx, private readonly replace: () => void) {
    this.manager = ctx.enemies as EnemyManager;
    ctx.events.on('prisoner:secured', ({ enemy }) => {
      if (this.id === 'capture' && this.owns(enemy.uid)) this.secured = true;
    });
  }

  owns(uid: number): boolean { return uid !== this.reserve && this.actors.get(uid)?.uid === uid; }

  get target(): Enemy | undefined {
    for (const [uid, e] of this.actors) if (uid !== this.reserve && e.uid === uid && e.alive) return e;
    return undefined;
  }

  private spawn(spots: readonly Spot[], role: Role): void {
    const o = this.manager.outpost;
    if (!o) return;
    const squad = role === 'live' ? o.muster(spots.length, new Vector3(spots[0]![0], 0, spots[0]![1])) : null;
    for (const [x, z] of spots) {
      const pos = new Vector3(x, 0, z);
      const e = squad ? o.enlistInto(squad, 'trooper', pos) : this.manager.spawn('trooper', pos);
      if (!e) continue;
      this.actors.set(e.uid, e);
      const s = soldierOf(e)!;
      s.grenades = s.flashes = 0;
      s.noLastStand = true;
      e.yaw = Math.atan2(this.ctx.player.position.x - x, this.ctx.player.position.z - z);
      if (role !== 'plated') {
        for (const plate of e.plates) plate.mesh.visible = false;
        e.plates = [];
        e.armor = 0;
      }
      if (role === 'live') {
        e.damageMul *= this.id === 'field' ? .55 : .12;
        continue;
      }
      if (role === 'witness') {
        this.kneel(s);
        continue;
      }
      if (role === 'reserve') this.reserve = e.uid;
      s.holdout = true;
      s.silent = true;
      e.dummy = true;
      e.attacks = [];
      e.behaviours = [];
      e.mode = 'hold';
      e.face = 'player';
      pose(e, role === 'reserve' ? 'crouch' : 'stand');
    }
  }

  private kneel(s: Soldier): void {
    const o = this.manager.outpost!;
    s.holdout = s.refused = false;
    s.fake = null;
    if (!s.surrendered) {
      o.collapse(s, 'surrender');
      if (s.fate !== 'surrender') return;
      o.onSurrender(s);
    }
    if (this.id === 'release') s.questioned = true;
    protect(s, this.ctx.time.elapsed);
  }

  private fill(): void {
    const id = this.id;
    if (id === 'nuke') return this.spawn(TOWN_SUBJECTS, 'held');
    const spots = group[id];
    if (!spots) return;
    const role: Role = id === 'armour' || id === 'ap' || id === 'energy' ? 'plated'
      : id === 'guard' || id === 'parry' || id === 'field' || id === 'surrender' ? 'live'
      : id === 'question' || id === 'release' || id === 'capture' || id === 'execution' ? 'witness' : 'held';
    this.spawn(spots, role);
    if (id === 'field' && this.actors.size) this.hadPatrol = true;
    if (id === 'question') this.spawn([[10, -303]], 'reserve');
  }

  enter(id: DrillId): void {
    const carry = (id === 'question' && this.id === 'surrender') || (id === 'release' && this.id === 'question');
    const keep = carry ? this.target : undefined;
    this.clear(true, keep);
    this.id = id;
    if (!keep) this.fill();
    else if (id === 'question') this.spawn([[10, -303]], 'reserve');
  }

  clear(withdraw = false, keep?: Enemy): void {
    for (const [uid, e] of this.actors) {
      if (withdraw && e !== keep && e.alive && e.uid === uid) this.manager.withdraw(e);
    }
    this.actors.clear();
    if (keep) this.actors.set(keep.uid, keep);
    this.reserve = -1;
    this.retry = this.waiting = 0;
    this.hadPatrol = this.secured = false;
  }

  /** Return success only from an observed result or a still-valid interaction. No random surrender or one-shot spawn dependency. */
  tick(dt: number): boolean {
    const id = this.id;
    if (!group[id]) return false;
    if (this.secured) return true;
    for (const [uid, e] of this.actors) {
      if (e.uid !== uid || !e.alive) this.actors.delete(uid);
      else if (id === 'surrender') {
        // A downed squadmate still occupies a pool slot. Only active fighters can hold up the surrender.
        const s = soldierOf(e);
        if (!s?.executing && (e.downed || s?.downed || (!s?.fighting && !s?.surrendered))) {
          this.manager.withdraw(e);
          this.actors.delete(uid);
        }
      }
    }
    const target = this.target;
    const s = target && soldierOf(target);
    if (id === 'field' && this.hadPatrol) {
      for (const e of this.actors.values()) if (soldierOf(e)?.fighting && e.position.y > -2) return false;
      return true;
    }
    if (s?.executing) return false;
    if (id === 'surrender' && target && s) {
      if (this.actors.size > 1 && !s.surrendered && s.fighting) return false;
      if (s.fighting) this.kneel(s);
      if (usable(s, 'question')) return true;
    } else if (id === 'question' || id === 'release' || id === 'execution' || id === 'capture') {
      if (s && usable(s, id)) {
        if (s.cuffed) {
          this.waiting += dt;
          if (this.waiting < 24) return false;
        } else if (s.e.position.y > -1 && s.e.position.y < 4 && Math.abs(s.e.position.x) < 20 && Math.abs(s.e.position.z + 291) < 18) {
          protect(s, this.ctx.time.elapsed);
          this.retry = 0;
          return id === 'question' && s.questioned;
        }
      }
    } else if (target && !target.downed && !s?.downed && !s?.surrendered &&
      (id !== 'kata' || this.actors.size >= 4)) {
      this.retry = 0;
      return false;
    }
    this.retry += dt;
    if (this.retry >= 1.15) {
      this.clear(true);
      if (id === 'surrender') this.spawn(witness, 'witness');
      else this.fill();
      this.replace();
    }
    return false;
  }
}
