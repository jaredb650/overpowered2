/**
 * The firehose: a gun whose single rounds barely push (the Tacker) pushes harder the longer it keeps hitting the same body.
 * Each body it hits has a level, 0 to 1: every hit adds `step` and it falls by e every `tau` seconds, so a steady spray
 * fills it in about 0.4 s and a pause empties it in about as long. The level multiplies the hit's push on the living
 * (enemies/damage.ts), on a body that is down, and on a corpse (gore `damageCorpse`), each capped so it never throws.
 *
 * One table for the living and the dead, keyed by the body's `CharacterInstance`, so a man shoved while alive is shoved on
 * when he drops. Fixed slots, no allocation: the oldest is reused. The host's numbers move the living (their push reaches a
 * co-op guest in the snapshots); corpses are each screen's own, as every round into them is.
 */
export interface HoseSpec {
  /** Level added by a hit. */
  step: number;
  /** Seconds for the level to fall by e. */
  tau: number;
  /** Metres per second of extra shove a hit adds on a 70 hp man at full level, and the most the hose's push may reach. */
  shove: number;
  maxSpeed: number;
  /** At full level the push the hit's reaction is chosen by is this many times the round's own (stumbles and staggers). */
  react: number;
  /** At full level a body that is down, or dead, takes this many times the round's own push. */
  body: number;
}

/** The guns that hose, by the damage's source. */
export const HOSES: Readonly<Record<string, HoseSpec>> = {
  tacker: { step: 0.2, tau: 0.25, shove: 0.42, maxSpeed: 1.6, react: 3, body: 3.2 },
};

export const hoseOf = (source: string): HoseSpec | undefined => (Object.hasOwn(HOSES, source) ? HOSES[source] : undefined);

const SLOTS = 32;

export class HoseMeter {
  private readonly keys: (object | null)[] = new Array<object | null>(SLOTS).fill(null);
  private readonly levels = new Float32Array(SLOTS);
  private readonly at = new Float64Array(SLOTS);
  private next = 0;

  /** The level on `key` at world time `now` after a hit from `spec`: decays it since its last hit, then adds the step. */
  hit(key: object, spec: HoseSpec, now: number): number {
    let i = this.keys.indexOf(key);
    if (i < 0) {
      i = this.next;
      this.next = (i + 1) % SLOTS;
      this.keys[i] = key;
      this.levels[i] = 0;
      this.at[i] = now;
    }
    const level = Math.min(1, this.decayed(i, spec, now) + spec.step);
    this.levels[i] = level;
    this.at[i] = now;
    return level;
  }

  /** The level on `key` at `now`, with no hit. */
  level(key: object, spec: HoseSpec, now: number): number {
    const i = this.keys.indexOf(key);
    return i < 0 ? 0 : this.decayed(i, spec, now);
  }

  clear(): void {
    this.keys.fill(null);
    this.levels.fill(0);
    this.next = 0;
  }

  private decayed(i: number, spec: HoseSpec, now: number): number {
    // A clock that went back (a new run) starts over.
    const dt = now - this.at[i]!;
    return dt < 0 ? 0 : this.levels[i]! * Math.exp(-dt / spec.tau);
  }
}

/** The one meter, shared by enemies/damage.ts and gore: the same body is the same key in both. */
export const HOSE = new HoseMeter();

/**
 * The extra shove (m/s along the shot) a hosed hit adds on a living body of `hp`, given how fast the hose already pushes it
 * along the shot (`along`): `shove` at full level on a 70 hp man, less on a bigger one, never past `maxSpeed`.
 */
export function hoseShove(spec: HoseSpec, level: number, hp: number, along: number): number {
  const size = Math.min(1, Math.max(0.35, 70 / Math.max(hp, 1)));
  const want = spec.shove * level * size;
  return Math.max(0, Math.min(want, spec.maxSpeed * size - Math.max(along, 0)));
}
