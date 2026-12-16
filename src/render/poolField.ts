/** A measured reservoir owns one small tile while mobile. Each texel
 * contains coverage and liquid depth. The interior has a one-cell guard
 * so linear filtering never samples a neighbouring reservoir. */
export const BED_COUNT = 8, BED_ARCHIVE = 16, BED_SIZE = 35, BED_STEP = 0.016;
export interface PoolField {
  readonly slot: number;
  readonly pixels: Uint8Array;
  x0: number;
  z1: number;
  dirty: boolean;
}
