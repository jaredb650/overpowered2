/**
 * The rotary guns' spin sounds (`minigun_spinup`, `minigun_spin_loop`, `minigun_spindown`): the owner's recordings since
 * 2026-12-04, played by every rotary gun in the game (the Trommel, the door gun, the emplacements, the Frame's arms, the
 * Commander's suit, the rival Frame). docs/notes/audio.md, "The Trommel".
 */

/**
 * Seconds of `minigun_spindown` per unit of spin, for a gun let go part way up: it starts the file `(1 - spin)` of this in.
 * Measured on the file (its drive harmonic, 371 Hz at full speed in the spin loop): 347 Hz as it opens, 252 at 0.5 s, half
 * speed (185 Hz) at 0.92 s, 131 Hz at 1.4 s, then it stops on a step at 1.46 s. Twice the half-speed point, so a gun let go
 * at half spin starts the file at its half-speed point. (The synth run-down it replaced was written over 1.1 s.)
 */
export const SPINDOWN_RUNDOWN = 1.83;
/**
 * The latest the run-down is started, seconds: 0.36 s before the file's end, where it turns at 0.43 of full speed, about the
 * pitch the spin loop keeps with the barrels barely turning (0.45). A gun let go under 0.4 spin hears this last part.
 */
export const SPINDOWN_LATEST = 1.1;

/** Seconds into `minigun_spindown` to start it for a gun let go at `spin` (0..1). */
export function spindownOffset(spin: number): number {
  return Math.min(SPINDOWN_LATEST, Math.max(0, 1 - spin) * SPINDOWN_RUNDOWN);
}

/** Seconds of `minigun_spinup` to full pitch (the file is 0.965 s long, full pitch at ~0.85 s). */
export const SPINUP_RAMP = 0.85;

/**
 * Seconds into `minigun_spinup` to start it for a gun that spins up faster than the stock rotary (`baseSpinUp`) at `pitch`.
 * Keeps the spin-up reaching full pitch at the same proportional moment as stock (0 when `spinUp >= baseSpinUp`).
 */
export function spinupOffset(spinUp: number, baseSpinUp: number, pitch = 1): number {
  if (spinUp >= baseSpinUp || baseSpinUp <= 0) return 0;
  return Math.max(0, SPINUP_RAMP * (1 - (spinUp / baseSpinUp) * pitch));
}

