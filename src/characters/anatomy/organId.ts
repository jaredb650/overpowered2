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

/** A closed section in the same material frame as the original organ.
 * XYZ values are fractions of its intact radii. Faces use local indices.
 * Each section owns its buffers, including across a delayed separation. */
export interface OrganSection {
  readonly points: Float32Array;
  readonly faces: Uint16Array;
  readonly lining: Uint8Array;
}
