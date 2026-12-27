/**
 * Who comes in an Overtime round, and by which way. Pure: no three.js, no Ctx. `OvertimeWaves` (loop.ts) feeds what this returns.
 *
 * The round's men come from `overtimeRound(n)` in plan.ts, exactly. Squads are 3 men up to the round's biggest; a squad is one of
 * the Outpost's eight templates grown with extra seats (a big squad is a section, so it gets more rifles and, now and then, a
 * second heavy). Each squad is given a way in by quota, so the shares over a round are the table's within one squad's rounding.
 *
 * What the Commander's men learned and keeps (plan.ts `AFTER_ROUND_10`): shotgun pairs, and his directed teams that are not
 * retired (the anti-air team, snipers, the crossfire lane, hiders). Those teams take their posts by walking, so they come in by
 * gate, and they are counted inside the round's men. No burner: the Flame Trooper is the Overtime flamer.
 */
import { arrange, isSniperPair } from '../variants/roster';
import type { EnemyId } from '../../../core/gameplay';
import type { AdaptationId, TrickId } from '../../commander/adaptations';
import { plansFor, SNIPER, type SquadPlan } from '../../commander/director';
import type { EliteArrival } from '../elite/arrival';
import type { EliteTeamId } from '../elite/plan';
import type { EliteSpecialtyId } from '../elite/specialistPlan';
import { MIN_SQUAD, SQUAD_TEMPLATES } from '../doctrine';
import { AFTER_ROUND_10, sheetOf, WAYS, type OvertimeRound, type TroopId, type Way } from './plan';
import { troopSeats } from './troops';

/**
 * What each seat of a squad is for, as the men arrive (the loop's `man` hook is told). Compose deals the defaults; stage 2 rewrites
 * them in its `round` hook before anyone arrives (the platoon leader and his radio man ride in one squad's seats).
 */
export type Seat = 'leader' | 'radio' | 'troop' | 'member' | 'platoonLeader' | 'platoonRadio';

export interface OtSquad {
  /** In seat order. */
  members: EnemyId[];
  /** One a member, in the same order. */
  seats: Seat[];
  way: Way;
  /** The Commander's kept team this squad is (it takes posts and comes by gate), or null for a squad that thinks for itself. */
  plan: SquadPlan | null;
  /** The troop seat: the new troop this squad carries in its last rifle seat, or null. Filled with an ordinary man until the troop is built. */
  troop: TroopId | null;
  /** An Elite team (outpost/elite): its men are Elites and it comes as one squad. */
  elite?: EliteTeamId;
  /** An Elite team's specialists, one entry a member (outpost/elite/specialistPlan.ts). */
  specials?: readonly (EliteSpecialtyId | null)[];
}

export interface OtWave {
  round: number;
  squads: OtSquad[];
  /** Men in all squads: always `overtimeRound(n).men`. */
  men: number;
  /** This wave rolled its Item 9 chance. He is extra, never counted in `men`, and comes only once he is built. */
  item9: boolean;
}

/** Seats added to a template to make a section, weighted. A big squad is mostly rifles. */
const EXTRA_SEATS: readonly (readonly [EnemyId, number])[] = [
  ['trooper', 5], ['gunner', 1.6], ['brute', 0.9], ['rocketeer', 0.8], ['riot', 0.8], ['warden', 0.5],
];
/** Most of one heavy role in one squad, whatever the template and the extra seats rolled. */
const ROLE_CAP: Partial<Record<EnemyId, number>> = { brute: 2, rocketeer: 2, warden: 1, riot: 2 };
/** How often a round whose Commander never sent for snipers still brings one team (a sniper and his Spotter). */
const SNIPERS_ANYWAY = 0.7;
/** Kept directed teams, best first: when the gate quota is short, the first ones stay. */
const TEAM_ORDER: readonly AdaptationId[] = ['manpads', 'snipers', 'smoke', 'crossfire', 'hiders'];

const pickWeighted = <T>(rows: readonly (readonly [T, number])[], roll: () => number): T => {
  let total = 0;
  for (const r of rows) total += r[1];
  let r = roll() * total;
  for (const row of rows) {
    r -= row[1];
    if (r <= 0) return row[0];
  }
  return rows[rows.length - 1]![0];
};

/** Squad sizes for `men` men, each in [lo, hi], summing exactly to `men`. */
export function squadSizes(men: number, biggest: number, roll: () => number): number[] {
  const hi = Math.max(MIN_SQUAD, biggest);
  // A round of sections: the smallest regular squad is three short of the biggest, never under the Outpost's three.
  const lo = Math.max(MIN_SQUAD, hi - 3);
  const out: number[] = [];
  let left = men;
  while (left > 0) {
    if (left <= hi) {
      if (left >= MIN_SQUAD || out.length === 0) out.push(left);
      else {
        // One or two men are no squad: they fill seats in squads with room (always some: lo < hi).
        for (let i = 0; i < out.length && left > 0; i++) {
          while (out[i]! < hi && left > 0) {
            out[i]!++;
            left--;
          }
        }
        if (left > 0) out.push(left);
      }
      break;
    }
    let s = lo + Math.floor(roll() * (hi - lo + 1));
    if (left - s < MIN_SQUAD) s = left - MIN_SQUAD;
    out.push(s);
    left -= s;
  }
  return out;
}

/** Troopers a squad cannot do without: its lead and its medic, and from five men a third to carry the radio. */
const riflesIn = (size: number): number => (size >= 5 ? 3 : 2);

/** A squad of exactly `size`: a template, cut or grown with extra seats under the role caps. */
export function buildSquad(size: number, round: number, roll: () => number): EnemyId[] {
  // A sniper team is two men and stays two (`composeOvertimeRound` sends them).
  const open = SQUAD_TEMPLATES.filter(t => t.from <= round && !isSniperPair(t.members));
  const tpl = pickWeighted(open.map(t => [t, t.weight] as const), roll);
  const out = tpl.members.slice(0, size);
  const count = (id: EnemyId): number => out.filter(m => m === id).length;
  while (out.length < size) {
    let id = pickWeighted(EXTRA_SEATS, roll);
    const cap = ROLE_CAP[id];
    if (cap !== undefined && count(id) >= cap) id = 'trooper';
    // Seat order: a rifle at the front leads, so extra rifles go behind the first man and heavies at the back.
    out.push(id);
  }
  // A lead and a medic in every squad; the round's men are counted, so seats change hands and none is added (variants/roster.ts).
  return arrange(out, round, size, roll, true, riflesIn(size));
}

/** Shotgun pairs: what the Commander's men learned of a player who closes in (`refit` without the burner). */
function shotgunPairs(squad: EnemyId[]): void {
  let swapped = 0;
  let rifles = squad.filter(m => m === 'trooper').length;
  for (let i = 1; i < squad.length && swapped < 2; i++) {
    // Never the lead's, the medic's or the radio's (variants/roster.ts).
    if (squad[i] !== 'trooper' || rifles <= riflesIn(squad.length)) continue;
    rifles--;
    squad[i] = 'gunner';
    swapped++;
  }
}

/**
 * Splits `n` squads by the table's shares, largest remainder first, so the counts are within one squad of the share.
 * Ties go in the table's order (gate, rope, parachute).
 */
export function wayQuota(n: number, shares: Readonly<Record<Way, number>>): Record<Way, number> {
  const out: Record<Way, number> = { gate: 0, rope: 0, parachute: 0 };
  const rem: [Way, number][] = [];
  let given = 0;
  for (const w of WAYS) {
    const exact = (n * shares[w]) / 100;
    out[w] = Math.floor(exact);
    given += out[w];
    rem.push([w, exact - out[w]]);
  }
  rem.sort((a, b) => b[1] - a[1]);
  for (let i = 0; given < n; i++) {
    const [w, r] = rem[i % rem.length]!;
    if (r <= 0 && shares[w] <= 0) continue;
    out[w]++;
    given++;
  }
  return out;
}

/** Commander's answers still standing after the handover: what he fielded, minus what retired with him. */
export function keptOf<T extends AdaptationId | TrickId>(ids: Iterable<T>): Set<T> {
  const out = new Set<T>();
  for (const id of ids) if (AFTER_ROUND_10[id] === 'keep') out.add(id);
  return out;
}

export interface ComposeOptions {
  roll?: () => number;
  /** The Commander's fielded answers (only the kept ones are used). */
  have?: ReadonlySet<AdaptationId>;
  tricks?: ReadonlySet<TrickId>;
  /** Picks a troop seat for a squad of this way, or null. The loop's ledger (troops.ts); none means ordinary men. */
  seat?: (squad: OtSquad) => TroopId | null;
  /** This wave's Item 9 chance, if not the table's (the loop adds the pity and zeroes it while he is out). */
  item9Chance?: number;
  /** Elite teams to come this round (outpost/elite/arrival.ts), part of the round's men, in the order they come. */
  elite?: readonly EliteArrival[];
}

/** The round's squads in the order they come. Every man in `r.men` is in exactly one squad with a way in. */
export function composeOvertimeRound(r: OvertimeRound, opts: ComposeOptions = {}): OtWave {
  const roll = opts.roll ?? Math.random;
  const have = keptOf(opts.have ?? []);
  const tricks = keptOf(opts.tricks ?? []);

  // His kept teams first, in his order of importance; at most the gate's share of squads, since they walk to their posts.
  const sizes = squadSizes(r.men, r.biggestSquad, roll);
  const quota = wayQuota(sizes.length, r.shares);
  const plans: SquadPlan[] = [];
  const all = plansFor(r.round, have, tricks);
  const used = all.map(() => false);
  for (const id of TEAM_ORDER) {
    if (!have.has(id)) continue;
    // `smoke` fields a second sniper: the same plan as `snipers`, so it is matched by job, one plan each.
    const job = id === 'smoke' ? 'snipers' : id;
    const i = all.findIndex((p, k) => !used[k] && teamFor(p) === job);
    if (i < 0 || plans.length >= quota.gate) continue;
    used[i] = true;
    plans.push(all[i]!);
  }
  if (!plans.includes(SNIPER) && plans.length < quota.gate && roll() < SNIPERS_ANYWAY) plans.push(SNIPER);
  // The teams' men come out of the round's men: rebuild the sizes for what is left, then the quota for the whole list.
  let teamMen = 0;
  for (const p of plans) teamMen += p.members.length;
  // The Elite teams' men are the round's men too: the garrison makes up the rest.
  const elite = opts.elite ?? [];
  let eliteMen = 0;
  for (const t of elite) eliteMen += t.members.length;
  const rest = squadSizes(Math.max(0, r.men - teamMen - eliteMen), r.biggestSquad, roll);
  const total = plans.length + rest.length + elite.length;
  const q = wayQuota(total, r.shares);

  const ways: Way[] = [];
  for (let i = 0; i < plans.length; i++) ways.push('gate');
  const left: Record<Way, number> = { gate: Math.max(0, q.gate - plans.length), rope: q.rope, parachute: q.parachute };
  // If the teams took more gate seats than the quota (cannot happen: capped above), the rest still sum to the list.
  const order = dealWays(left, rest.length + elite.length, r.firstWay, roll);

  const squads: OtSquad[] = [];
  for (let i = 0; i < plans.length; i++) squads.push({ members: [...plans[i]!.members], seats: [], way: 'gate', plan: plans[i]!, troop: null });
  const regular: OtSquad[] = [];
  for (let i = 0; i < rest.length; i++) {
    const members = buildSquad(rest[i]!, r.round, roll);
    if (have.has('shotguns')) shotgunPairs(members);
    regular.push({ members, seats: [], way: order[i]!, plan: null, troop: null });
  }
  // Regular squads come first (the round opens on a fight, and on its first way), then a kept team every few squads.
  const out: OtSquad[] = [];
  const every = squads.length > 0 ? Math.max(1, Math.floor(regular.length / (squads.length + 1))) : Infinity;
  let t = 0;
  for (let i = 0; i < regular.length; i++) {
    out.push(regular[i]!);
    if ((i + 1) % every === 0 && t < squads.length) out.push(squads[t++]!);
  }
  while (t < squads.length) out.push(squads[t++]!);
  if (opts.seat) for (const s of out) {
    if (s.plan || !(s.troop = opts.seat(s))) continue;
    // A troop sits in riflemen's seats. The lead and the medic keep theirs, so another man's seat goes to a rifle if they are short.
    s.members = arrange(s.members, r.round, s.members.length, () => 1, true, 2 + (sheetOf(s.troop)?.men ?? 1));
  }
  // Elite teams spread through the round: the first comes second, so the fight opens on the garrison and the shield is seen early.
  const gap = elite.length > 0 ? Math.max(1, Math.floor(out.length / elite.length)) : 0;
  for (let i = 0; i < elite.length; i++) {
    const a = elite[i]!;
    let way = order[rest.length + i]!;
    // A heavy gun crew does not jump (as the Garrison's does not).
    if (way === 'parachute' && a.specials?.includes('emplacement')) way = 'gate';
    const squad: OtSquad = { members: [...a.members], seats: [], way, plan: null, troop: null, elite: a.type };
    if (a.specials) squad.specials = [...a.specials];
    out.splice(Math.min(out.length, 1 + i * (gap + 1)), 0, squad);
  }
  for (const s of out) s.seats = seatsOf(s);

  let men = 0;
  for (const s of out) men += s.members.length;
  const chance = opts.item9Chance ?? r.item9Chance;
  return { round: r.round, squads: out, men, item9: chance > 0 && roll() < chance };
}

/** The default seats: the first man leads, the first rifle after him carries the radio, a troop's seats are its own. */
export function seatsOf(sq: Pick<OtSquad, 'members' | 'troop' | 'elite'>): Seat[] {
  const seats: Seat[] = sq.members.map((_, i) => (i === 0 ? 'leader' : 'member'));
  const troop = sq.troop ? troopSeats(sq.members, sheetOf(sq.troop)?.men ?? 1) : [];
  for (const i of troop) seats[i] = 'troop';
  // An Elite team has no garrison rifleman: its second man carries it.
  const radio = sq.members.findIndex((m, i) => i > 0 && (m === 'trooper' || !!sq.elite) && seats[i] === 'member');
  if (radio > 0) seats[radio] = 'radio';
  return seats;
}

function teamFor(p: SquadPlan): AdaptationId | null {
  switch (p.jobs[0]) {
    case 'manpads': return 'manpads';
    case 'sniper': return 'snipers';
    case 'lane': return 'crossfire';
    case 'hider': return 'hiders';
    default: return null;
  }
}

/**
 * The ways for `n` squads, mixed through the round so no way comes all at once, and opening on `first` when the table says so.
 * Built by picking, each time, the way furthest behind its share so far (a small roll breaks ties), which keeps every prefix close
 * to the shares too.
 */
function dealWays(left: Record<Way, number>, n: number, first: Way | null, roll: () => number): Way[] {
  const want = { ...left };
  let sum = 0;
  for (const w of WAYS) sum += want[w];
  // `left` sums to n unless the teams ate gate seats; top up from the biggest share.
  while (sum < n) {
    const big = WAYS.reduce((a, b) => (want[a] >= want[b] ? a : b));
    want[big]++;
    sum++;
  }
  const given: Record<Way, number> = { gate: 0, rope: 0, parachute: 0 };
  const out: Way[] = [];
  for (let i = 0; i < n; i++) {
    let pick: Way | null = null;
    if (i === 0 && first && want[first] > 0) pick = first;
    else {
      let best = -Infinity;
      for (const w of WAYS) {
        if (given[w] >= want[w]) continue;
        const behind = want[w] / n - given[w] / (i + 1) + roll() * 0.05;
        if (behind > best) {
          best = behind;
          pick = w;
        }
      }
    }
    const w = pick ?? 'gate';
    given[w]++;
    out.push(w);
  }
  return out;
}
