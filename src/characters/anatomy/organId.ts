/**
 * The organs that can be thrown out of a body (gore's blow-out), each with a number: it rides above the part in a vertex's
 * code as a broken joint's does for a shard, and the body's own texels say which have gone (`Character.takeOrgan`), so a
 * lung lying on the floor is not also still in the chest it came from. 0 is an organ that never leaves.
 */
export const Organ = { lungL: 1, lungR: 2, heart: 3, liver: 4, stomach: 5, brain: 6 } as const;

/** Compact snapshot at separation. Coordinates are relative to the fitted
 * membrane extent. No character, geometry or pool references travel with it. */
export interface OrganInjury {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly loss: number;
  readonly surface?: OrganSection;
}

export const SECTION_VERTICES = 3072;
export const SECTION_INDICES = SECTION_VERTICES * 6 + 192;

/** A closed section in the same material frame as the original organ.
 * XYZ values are fractions of its intact radii. Faces use local indices.
 * Each section owns its buffers, including across a delayed separation. */
export interface OrganSection {
  readonly points: Float32Array;
  readonly faces: Uint16Array;
  readonly lining: Uint8Array;
  readonly material?: CutMaterial;
  /** A cut made on a loose piece can hand the same clipped cells to its
   * solver immediately. Mounted wounds only fit these after separation. */
  readonly cells?: Uint16Array;
}

/** The shape is the immutable numerical fit shared by this archetype.
 * A cut keeps only its own material field and surface-to-edge mapping.
 * The key a*N+b refers to a crossing on the edge from a to b. The case
 * a=b refers to an original corner on the outer membrane. */
export interface CutMaterial {
  readonly shape: import('./organVolume').OrganVolume;
  readonly field: Float32Array;
  readonly keys: Uint32Array;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly cuts: number;
  readonly loss: number;
}
