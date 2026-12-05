/**
 * Which execution (spec section 4), picked when the hold completes from the ones a man allows. Pure but for `Math.random`,
 * which tests seed.
 *
 *   base 1 each, times the scene's own `weight`, times the weapon in hand (a pistol: the pistol x3; a key-5 blade: the knife
 *   x3; a club: the head rip x2; a launcher: the grenade x2); each of the last two picked x0.15, and never the same three running.
 *   A body is offered only when some registered scene lists it. When any real scene is allowed, placeholders weigh 0, so the
 *   owner only ever sees finished scenes. The lab can force one kind.
 */
import type { WeaponId } from '../../../core/gameplay';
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

/** Some registered scene can be played on this body. */
export function bodyOffered(scenes: readonly ExecScene[], body: Body): boolean {
  for (const s of scenes) if (s.bodies.includes(body)) return true;
  return false;
}

/** The scenes a man allows: on his body, and the scene's own condition (head whole, arm on, a lane). */
export function allowedScenes(scenes: readonly ExecScene[], f: PickFacts, out: ExecScene[] = []): ExecScene[] {
  out.length = 0;
  for (const s of scenes) {
    if (!s.bodies.includes(f.body)) continue;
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
  let anyReal = false;
  for (const s of allowed) if (!s.placeholder) anyReal = true;
  const last = recent[recent.length - 1];
  const before = recent[recent.length - 2];
  let total = 0;
  const w = WEIGHTS;
  w.length = allowed.length;
  for (let i = 0; i < allowed.length; i++) {
    const s = allowed[i]!;
    let x = baseWeight(s, f, anyReal);
    if (s.id === last) x *= REPEAT;
    if (s.id === before) x *= REPEAT;
    // Never three running: two already in a row rules the third out, if anything else can be played.
    if (last !== undefined && last === before && s.id === last && allowed.some(o => o.id !== last && baseWeight(o, f, anyReal) > 0)) x = 0;
    w[i] = x;
    total += x;
  }
  if (total <= 0) return allowed[0]!;
  let r = roll * total;
  for (let i = 0; i < allowed.length; i++) {
    r -= w[i]!;
    if (r < 0) return allowed[i]!;
  }
  return allowed[allowed.length - 1]!;
}
const WEIGHTS: number[] = [];
