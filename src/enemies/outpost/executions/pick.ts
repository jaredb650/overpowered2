/**
 * Which execution (spec section 4), picked when the hold completes from the ones a man allows. Pure but for `Math.random`,
 * which tests seed.
 *
 *   base 1 each, times the scene's own `weight`, times the weapon in hand (a pistol: the pistol x3; a key-5 blade: the knife
 *   x3; a club: the head rip x2; a launcher: the grenade x2); each of the last two picked x0.15, and never the same three running.
 *   A body is offered only when some registered scene lists it. When any real scene is allowed, placeholders weigh 0, so the
 *   owner only ever sees finished scenes. The lab can force one kind.
 *
 * Weapon sets (katana plan section 3): a scene with `weapons` is offered only with one of them in hand. When the weapon in
 * hand owns at least one scene that can be played on this man, only such scenes are drawn from (with the katana out, the
 * stomp, pistol, knife, grenade and head rip never play); with none that fits, the ordinary set plays, so F never does
 * nothing. Among a weapon's own scenes the last one played weighs 0 whenever another can be drawn, and the one before it
 * 0.3 (with one scene allowed it repeats, as the stomp does).
 */
import type { WeaponId } from '../../../core/gameplay';
import { canApproach } from './approach';
import type { Body, ExecId, ExecScene, PickFacts } from './scene';

/** The weapon in hand makes one kind likelier. */
export const WEAPON_BIAS: Readonly<Partial<Record<ExecId, { weapons: readonly WeaponId[]; times: number }>>> = {
  pistol: { weapons: ['ultramag', 'judge', 'autoraffica', 'tacker'], times: 3 },
  knife: { weapons: ['knife', 'sword'], times: 3 },
  headRip: { weapons: ['crowbar', 'shovel', 'baton'], times: 2 },
  grenade: { weapons: ['rocket', 'mgl', 'satchel', 'quiver'], times: 2 },
};
/** Each of the last two picks is this much less likely. */
export const REPEAT = 0.15;
/** A weapon's own scenes: the last one weighs this (none, while another can be drawn), the one before it this. */
export const OWN_LAST = 0;
export const OWN_BEFORE = 0.3;

/** The scene belongs to a weapon set, and `weapon` is in it. */
export const ownedBy = (s: ExecScene, weapon: WeaponId): boolean => s.weapons !== undefined && s.weapons.includes(weapon);

/** Some registered scene can be played on this body (with `weapon`, by a scene that weapon may use). */
export function bodyOffered(scenes: readonly ExecScene[], body: Body, weapon?: WeaponId): boolean {
  for (const s of scenes) if (!s.haul && s.bodies.includes(body) && (weapon === undefined || !s.weapons || s.weapons.includes(weapon))) return true;
  return false;
}

/** Lying, or half way up off the floor. */
export const isGrounded = (body: Body): boolean => body === 'downed' || body === 'floor' || body === 'fours';

/** The scenes a man allows: on his body, and the scene's own condition (head whole, arm on, a lane). */
export function allowedScenes(scenes: readonly ExecScene[], f: PickFacts, out: ExecScene[] = []): ExecScene[] {
  out.length = 0;
  for (const s of scenes) {
    if (!s.bodies.includes(f.body)) continue;
    // Reeled in on the Gaff's hook: its own scenes, and never anywhere else.
    if ((s.haul === true) !== (f.hauled === true)) continue;
    // A grounded Elite is not finished with a stomp: his own slow scenes, whatever is in hand, and nobody else gets them.
    if ((s.grip === true) !== (f.elite === true && isGrounded(f.body))) continue;
    // A weapon's own scene, with another weapon in hand: never.
    if (s.weapons && !s.weapons.includes(f.weapon)) continue;
    if (s.allowed && !s.allowed(f)) continue;
    out.push(s);
  }
  return out;
}

/** A scene's weight for this man before the repeat rule. */
export function baseWeight(s: ExecScene, f: PickFacts, anyReal: boolean): number {
  if (s.placeholder && anyReal) return 0;
  let w = s.weight ? s.weight(f) : 1;
  const bias = WEAPON_BIAS[s.id];
  if (bias && bias.weapons.includes(f.weapon)) w *= bias.times;
  return Math.max(0, w);
}

/**
 * Picks one of `allowed` (null when it is empty). `recent` is the last picks, newest last; `force` the lab's kind, taken
 * when it is allowed. `roll` is 0..1 (Math.random by default).
 */
export function pickScene(
  allowed: readonly ExecScene[], f: PickFacts, recent: readonly ExecId[], force: ExecId | null = null, roll = Math.random(),
): ExecScene | null {
  if (allowed.length === 0) return null;
  if (force) {
    const forced = allowed.find(s => s.id === force);
    if (forced) return forced;
  }
  // The weapon's own set, when it has any scene here: only those are drawn from.
  let own = false;
  for (const s of allowed) if (ownedBy(s, f.weapon)) own = true;
  const pool = POOL;
  pool.length = 0;
  for (const s of allowed) if (!own || ownedBy(s, f.weapon)) pool.push(s);
  // Keep the weapon pool and its no-repeat rule. When a take can play
  // from here, use it before turning the victim to face the player.
  const last = recent[recent.length - 1];
  if (f.body === 'stand' && Math.abs(f.approachAngle ?? 0) > Math.PI / 4) {
    let n = 0;
    for (const s of pool) {
      if (canApproach(s.id) && (!own || s.id !== last) && baseWeight(s, f, true) > 0) pool[n++] = s;
    }
    if (n) pool.length = n;
  }
  let anyReal = false;
  for (const s of pool) if (!s.placeholder) anyReal = true;
  const before = recent[recent.length - 2];
  let total = 0;
  const w = WEIGHTS;
  w.length = pool.length;
  const takedownPool = f.body === 'back' || pool.some(s => s.takedown === true);
  for (let i = 0; i < pool.length; i++) {
    const s = pool[i]!;
    let x = baseWeight(s, f, anyReal);
    if (own) {
      // A weapon's own: never the last one again while another can be drawn; the one before it less likely.
      if (s.id === last && pool.some(o => o.id !== last && baseWeight(o, f, anyReal) > 0)) x *= OWN_LAST;
      if (s.id === before) x *= OWN_BEFORE;
    } else if (takedownPool) {
      // Rear takedowns alternate strictly: never the same one twice in a row while another can be drawn.
      if (s.id === last && pool.some(o => o.id !== last && baseWeight(o, f, anyReal) > 0)) x = 0;
    } else {
      if (s.id === last) x *= REPEAT;
      if (s.id === before) x *= REPEAT;
      // Never three running: two already in a row rules the third out, if anything else can be played.
      if (last !== undefined && last === before && s.id === last && pool.some(o => o.id !== last && baseWeight(o, f, anyReal) > 0)) x = 0;
    }
    w[i] = x;
    total += x;
  }
  if (total <= 0) return pool[0]!;
  let r = roll * total;
  for (let i = 0; i < pool.length; i++) {
    r -= w[i]!;
    if (r < 0) return pool[i]!;
  }
  return pool[pool.length - 1]!;
}
const WEIGHTS: number[] = [];
const POOL: ExecScene[] = [];
