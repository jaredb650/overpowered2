// Charge faster in the lull after a cleared wave. Booked seats include
// soldiers still in the arrival queue, so even a slow first spawn counts.
const WAVES = [
  ['slip.techWest', 'slip.techEast', 'slip.east', 'slip.west'],
  ['slip.truck1', 'slip.truck2', 'slip.w2'],
  ['slip.chopper', 'slip.jug'],
] as const;

export function bootRate(wave: number, roster: { spawned(tag: string): number; left(tag: string): number }): number {
  return WAVES[wave]?.every(tag => roster.spawned(tag) > 0 && roster.left(tag) === 0) ? 3 : 1;
}
