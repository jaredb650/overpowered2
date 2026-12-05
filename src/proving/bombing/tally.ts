/**
 * The Bombing Range's damage tally: what the range's own targets lost since the last reset. Buildings count once when they
 * collapse, soldiers and vehicles once when they die, air defences once when they go down. Rebuilding or removing a target is
 * not a kill and is not counted. Plain counting, for the tests.
 */

export type TallyKind = 'buildings' | 'soldiers' | 'vehicles' | 'defences';

export const TALLY_ROWS: readonly { readonly kind: TallyKind; readonly label: string }[] = [
  { kind: 'buildings', label: 'Buildings destroyed' },
  { kind: 'soldiers', label: 'Soldiers killed' },
  { kind: 'vehicles', label: 'Vehicles destroyed' },
  { kind: 'defences', label: 'Air defences down' },
];

export class Tally {
  buildings = 0;
  soldiers = 0;
  vehicles = 0;
  defences = 0;
  /** Bumped on every change, so a page can tell it is stale. */
  version = 0;

  add(kind: TallyKind, n = 1): void {
    if (n <= 0) return;
    this[kind] += n;
    this.version++;
  }

  reset(): void {
    this.buildings = this.soldiers = this.vehicles = this.defences = 0;
    this.version++;
  }

  get total(): number {
    return this.buildings + this.soldiers + this.vehicles + this.defences;
  }

  /** One line for the status bar. */
  line(): string {
    return `${this.buildings} building${this.buildings === 1 ? '' : 's'}, ${this.soldiers} soldier${this.soldiers === 1 ? '' : 's'}, ${this.vehicles} vehicle${this.vehicles === 1 ? '' : 's'}, ${this.defences} air defence${this.defences === 1 ? '' : 's'}`;
  }
}
