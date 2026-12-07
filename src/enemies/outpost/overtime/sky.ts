/**
 * One count of what is up in Overtime's sky, shared by every piece that flies something: the wave loop's transports and drop
 * planes now, the machines, the boss entrances and the tank's cargo plane later. Each registers its aircraft with a test that says
 * whether it is still up (busy, for a transport: men aboard or on the ropes). The loop sends a transport or a drop plane only while
 * its kind and the whole sky are under their limits, so a later stage's aircraft take slots from the waves, not on top of them.
 */
export type SkyKind = 'transport' | 'dropPlane' | 'helicopter' | 'jet' | 'doorGunner' | 'cargo';

/** At once, by kind, and of everything together (Rooftop's rule of two transports, and room for a mini-boss beside them). */
export const SKY_LIMITS = { transport: 2, dropPlane: 2, total: 5 } as const;

interface Entry {
  kind: SkyKind;
  up: () => boolean;
}

export class SkySlots {
  private readonly live: Entry[] = [];

  /** Registers an aircraft. `up` is asked every count; once it says no, the slot is free for good. */
  add(kind: SkyKind, up: () => boolean): void {
    this.live.push({ kind, up });
  }

  /** Aircraft up now: of one kind, or all of them. */
  count(kind?: SkyKind): number {
    let n = 0;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const e = this.live[i]!;
      if (!e.up()) {
        this.live.splice(i, 1);
        continue;
      }
      if (!kind || e.kind === kind) n++;
    }
    return n;
  }

  /** Room for one more of `kind`. */
  room(kind: 'transport' | 'dropPlane'): boolean {
    return this.count(kind) < SKY_LIMITS[kind] && this.count() < SKY_LIMITS.total;
  }

  reset(): void {
    this.live.length = 0;
  }
}
