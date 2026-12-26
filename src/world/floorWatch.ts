/**
 * Tells what rests on floors when to look down again: true for a few frames after a floor of a building has gone, because a
 * removed collider stays in the ray queries until the next physics step. One watch per system, asked once a frame.
 */
export class FloorWatch {
  private seen = 0;
  private left = 0;

  lost(world: { readonly lostFloors?: number } | undefined): boolean {
    const now = world?.lostFloors ?? 0;
    if (now !== this.seen) { this.seen = now; this.left = 3; }
    return this.left > 0 && this.left-- > 0;
  }
}
