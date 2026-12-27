/**
 * The Commander's things retire with him (plan section 2.3, plan.ts `AFTER_ROUND_10`). What his men learned stays: standing apart,
 * shotgun pairs, heavy helmets, no surrender, the anti-air team, snipers, hiders, the crossfire lane, smoke, false surrender and
 * playing dead. What he personally ran goes, now, and never comes back: mortar crews and spotters, sonar and radio jammers,
 * decoys, mines, tripwires, claymores, snares, rigged pickups, bait, rigged casualties, corpses and rooms, dead-man switches,
 * shutters, false chatter, radio silence and his radio orders. The floor is clean when the sky gets busy.
 */
import type { Commander } from '../../commander';
import type { Outpost } from '../index';
import { RETIRED, type RetiredId } from './plan';

/** Unit jobs that belong to a retired answer. A man with one of these jobs left on the field is still a retired thing. */
export const RETIRED_JOBS: ReadonlySet<string> = new Set(['spotter', 'mortar', 'jammer', 'radio', 'bait', 'casualty', 'possum', 'feign']);

/**
 * Runs once, as Overtime begins (`OutpostWaves.enterOvertime`, which the handover calls). Returns what retired, for
 * `overtime:entered`. From then on the Outpost no longer calls the Commander's wave start (outpost/index.ts `onWaveStart`), so he
 * is never armed again and lays nothing; his round composition and briefings are not called by the Overtime loop at all.
 */
export function retireCommander(c: Commander, o: Outpost): readonly RetiredId[] {
  // What he fielded is his own (private) record. Retired answers and tricks leave it, so nothing that asks `has` or `hasTrick`
  // (a dead-man switch on a new man, his feigned surrenders, false chatter, his tricks) acts on them again. Bracket access keeps
  // this out of commander/index.ts, which the handover piece owns. `fielded` keeps the history.
  const have = c['have'] as Set<string>;
  const tricks = c['tricks'] as Set<string>;
  for (const id of RETIRED) {
    have.delete(id);
    tricks.delete(id);
  }
  // Everything he laid or ran, off the map.
  c.devices.clear();
  c.traps.reset();
  c.barricades.reset();
  c.mortars.reset();
  c.jam.reset();
  c.orders.reset();
  // His radio orders end with him: the next one is never due (a new run's `reset` puts it back).
  c.orders['nextAt'] = Infinity;
  // Men still in a retired job (a prisoner who was a spotter, a possum nobody shot) lose it; kept jobs keep their men.
  for (let i = c.units.list.length - 1; i >= 0; i--) {
    const u = c.units.list[i]!;
    if (RETIRED_JOBS.has(u.kind)) c.units.drop(u.s);
  }
  c.units.setPlans([]);
  // Radio silence was his; the squads talk again. His ordered false surrender goes, so surrender comes back on, unless he had
  // turned it off for good (`noSurrender` stays). A cornered man's own fake surrender (flight.ts) is not his and is untouched.
  o.doctrine.radioSilence = false;
  o.doctrine.surrender = !c.holds('noSurrender');
  return RETIRED;
}

/** What of his is still on the map, by kind, for tests and the sim: empty after `retireCommander`. */
export function retiredLeft(c: Commander): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (k: string, n = 1): void => {
    if (n > 0) out[k] = (out[k] ?? 0) + n;
  };
  for (const d of c.devices.live) add(`device:${d.kind}`);
  add('shutters', c.barricades.count);
  for (const u of c.units.list) if (RETIRED_JOBS.has(u.kind) && u.s.e.alive) add(`unit:${u.kind}`);
  if (c.mortars.stage !== 'idle') add(`mortars:${c.mortars.stage}`);
  if (c.jam.jammed) add('jammed');
  for (const id of RETIRED) if (c.has(id as never) || c.hasTrick(id as never)) add(`answer:${id}`);
  return out;
}
