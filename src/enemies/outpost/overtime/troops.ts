/**
 * The troop slots: where stage 2's troops plug into the Overtime wave loop.
 *
 * A troop is a sheet in plan.ts (`TROOPS`) plus a builder registered here (`registerTroop`). The loop asks the ledger, as it
 * composes a round, which troop (if any) takes each squad's troop seat; and asks again as each man arrives, so the alive caps hold
 * on the field, not only on paper. A troop with no builder is never seated: its seats are ordinary men, which is what every seat is
 * until stage 2 lands. Item 9 has no seat (`loose`): he is a chance per wave, and comes only once his builder is in.
 *
 * Rules from plan.ts: at most `troopsPerSquad` (one) new troop in a squad; units alive per troop (`TroopOpen.alive`), units a round
 * (`perRound`), elite units alive (`eliteCap`, a pair is one unit), guaranteed troops (`everyRound`) first. Pure apart from the
 * builders' own hooks: the ledger keeps enemies by reference and never allocates on the frame.
 */
import type { Enemy } from '../../Enemy';
import type { Soldier } from '../soldier';
import type { OtSquad } from './compose';
import { nextItem9Chance, sheetOf, type OvertimeRound, type TroopId, type TroopOpen, type Way } from './plan';

/** What a stage-2 troop gives the loop. Everything else about him lives in his own file. */
export interface TroopBuilder {
  id: TroopId;
  /** The man (each man of a pair or team) joining his squad in the troop seat. Dress him, give him his job. */
  enlist(s: Soldier): void;
  /** Item 9 only: he arrives alone, at `at`, by `way`. Returns the body or null if there was no room. */
  arrive?(at: { x: number; y: number; z: number }, way: Way): Enemy | null;
  /** A way he may not use (a heavy gun team does not jump). Default: any. */
  ways?: readonly Way[];
}

const BUILDERS = new Map<TroopId, TroopBuilder>();

/** Stage 2: each troop's file calls this once, at import. */
export function registerTroop(b: TroopBuilder): void {
  BUILDERS.set(b.id, b);
}
/** Tests only. */
export function unregisterTroop(id: TroopId): void {
  BUILDERS.delete(id);
}
export const builderOf = (id: TroopId): TroopBuilder | undefined => BUILDERS.get(id);
export const isBuilt = (id: TroopId): boolean => BUILDERS.has(id);

interface Unit {
  troop: TroopId;
  men: Enemy[];
  /** Each man's uid as he joined: a pooled body reused for a new man has another. */
  uids: number[];
}

/** Who is on the field in a troop seat, and what each round has placed. One per run, owned by the loop. */
export class TroopLedger {
  private round: OvertimeRound | null = null;
  /** Units placed by `seat` this round, by troop. */
  private readonly planned = new Map<TroopId, number>();
  /** Units actually on the field (any man still alive), and men by body. */
  private readonly units: Unit[] = [];
  private readonly unitOf = new WeakMap<Enemy, Unit>();
  /** The unit each squad's men join, by squad: a pair's second man joins the first's unit. */
  private readonly squadUnit = new WeakMap<object, Unit>();

  reset(): void {
    this.round = null;
    this.planned.clear();
    this.units.length = 0;
  }

  /** A new round's rules. */
  begin(r: OvertimeRound): void {
    this.round = r;
    this.planned.clear();
    this.prune();
  }

  /** Units of a troop alive now. */
  alive(id: TroopId): number {
    this.prune();
    let n = 0;
    for (const u of this.units) if (u.troop === id) n++;
    return n;
  }

  /** Elite units alive now (rule 11: Optic and Linked Pair; Item 9 has his own cap). */
  elites(): number {
    this.prune();
    let n = 0;
    for (const u of this.units) if (sheetOf(u.troop)?.cls === 'elite') n++;
    return n;
  }

  /** The troop seat for a squad being composed, or null for an ordinary man. Guaranteed troops first, then the rarest. */
  seat(squad: Pick<OtSquad, 'way' | 'members'>): TroopId | null {
    const r = this.round;
    if (!r || r.troopsPerSquad < 1) return null;
    let best: TroopOpen | null = null;
    let bestScore = -Infinity;
    for (const t of r.troops) {
      const b = BUILDERS.get(t.troop);
      const sheet = sheetOf(t.troop);
      if (!b || !sheet || sheet.ration.perSquad < 1) continue;
      if (b.ways && !b.ways.includes(squad.way)) continue;
      // A two-man unit needs two rifle seats to take, and a squad with a lead and a medic besides.
      if (sheet.men > rifles(squad.members) || sheet.men + 2 > Math.max(3, squad.members.length)) continue;
      const placed = this.planned.get(t.troop) ?? 0;
      if (t.perRound !== null && placed >= t.perRound) continue;
      // On paper: never plan more units than may stand at once, counting those already out.
      if (placed + this.alive(t.troop) >= t.alive) continue;
      if (sheet.cls === 'elite' && this.plannedElites() + this.elites() >= r.eliteCap) continue;
      const score = (t.guaranteed && placed === 0 ? 100 : 0) - placed * 10 + Math.random();
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    if (!best) return null;
    this.planned.set(best.troop, (this.planned.get(best.troop) ?? 0) + 1);
    return best.troop;
  }

  /**
   * A man in a troop seat arrives. True if he is the troop (the builder has dressed him), false if the field is full of them and he
   * stays an ordinary man. `squad` ties a pair's two men into one unit.
   */
  claim(id: TroopId, s: Soldier, squad: object): boolean {
    const r = this.round;
    const b = BUILDERS.get(id);
    const sheet = sheetOf(id);
    if (!r || !b || !sheet) return false;
    let unit = this.squadUnit.get(squad);
    if (!unit || unit.troop !== id || unit.men.length >= sheet.men) {
      const open = r.troops.find(t => t.troop === id);
      if (!open || this.alive(id) >= open.alive) return false;
      if (sheet.cls === 'elite' && this.elites() >= r.eliteCap) return false;
      unit = { troop: id, men: [], uids: [] };
      this.units.push(unit);
      this.squadUnit.set(squad, unit);
    }
    unit.men.push(s.e);
    unit.uids.push(s.e.uid);
    this.unitOf.set(s.e, unit);
    b.enlist(s);
    return true;
  }

  /** Room this round for one more unit of this troop, counting those out and those already planned. False if it is not open. */
  room(id: TroopId): boolean {
    const r = this.round;
    const open = r?.troops.find(t => t.troop === id);
    if (!r || !open) return false;
    const placed = this.planned.get(id) ?? 0;
    if (open.perRound !== null && placed >= open.perRound) return false;
    if (placed + this.alive(id) >= open.alive) return false;
    return sheetOf(id)?.cls !== 'elite' || this.plannedElites() + this.elites() < r.eliteCap;
  }

  /** An Elite version of this troop (outpost/elite) is coming this round: it takes one of the troop's places. */
  reserve(id: TroopId): void {
    this.planned.set(id, (this.planned.get(id) ?? 0) + 1);
  }

  /** ...and has arrived: counted against the same caps. `unit` ties a crew's or a pair's two men together. */
  field(id: TroopId, e: Enemy, unit: object): void {
    let u = this.squadUnit.get(unit);
    if (!u || u.troop !== id || u.men.length >= (sheetOf(id)?.men ?? 1)) {
      u = { troop: id, men: [], uids: [] };
      this.units.push(u);
      this.squadUnit.set(unit, u);
    }
    u.men.push(e);
    u.uids.push(e.uid);
    this.unitOf.set(e, u);
  }

  /** A troop with no squad seat (Item 9) has arrived: on the field, he counts against his own alive cap. */
  loose(id: TroopId, e: Enemy): void {
    this.units.push({ troop: id, men: [e], uids: [e.uid] });
    this.unitOf.set(e, this.units[this.units.length - 1]!);
  }

  /** The troop a body is, or null. */
  troopOf(e: Enemy): TroopId | null {
    const u = this.unitOf.get(e);
    if (!u || !e.alive) return null;
    const i = u.men.indexOf(e);
    return i >= 0 && u.uids[i] === e.uid ? u.troop : null;
  }

  private plannedElites(): number {
    let n = 0;
    for (const [id, k] of this.planned) if (sheetOf(id)?.cls === 'elite') n += k;
    return n;
  }

  /** Drops units with nobody left alive. A pooled body reused for a new man is no longer in his old unit. */
  private prune(): void {
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i]!;
      let live = false;
      for (let k = 0; k < u.men.length; k++) if (u.men[k]!.alive && u.men[k]!.uid === u.uids[k]) live = true;
      if (!live) this.units.splice(i, 1);
    }
  }
}

const rifles = (members: readonly string[]): number => {
  let n = 0;
  for (let i = 1; i < members.length; i++) if (members[i] === 'trooper') n++;
  return n;
};

/** The seats in a squad that a troop takes: the last rifle seats (never the first, who leads). */
export function troopSeats(members: readonly string[], men: number): number[] {
  const out: number[] = [];
  for (let i = members.length - 1; i >= 1 && out.length < men; i--) if (members[i] === 'trooper') out.push(i);
  return out;
}

/**
 * Item 9's roll for one round. `base` is the round's table chance (0 before round 15 and on machine and boss rounds); `running` the
 * chance with its pity so far. Nothing is rolled and the pity does not move until his builder exists, so `comes` is never true for a
 * man who cannot come; and never while one is already out (never two).
 */
export function item9Roll(base: number, running: number, built: boolean, aliveNow: number, roll: () => number): { chance: number; comes: boolean; next: number } {
  if (!built || base <= 0 || aliveNow > 0) return { chance: 0, comes: false, next: running };
  const comes = roll() < running;
  return { chance: running, comes, next: nextItem9Chance(running, comes) };
}
