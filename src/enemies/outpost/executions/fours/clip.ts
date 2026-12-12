import type { Group, PerspectiveCamera, Vector3 } from 'three';
import type { Kit } from '../../../../weapons/viewmodels/kit/kit';

export interface Equipment {
  gun?: import('../../../../weapons/viewmodels/def').ViewDef;
  mods?: ReadonlySet<import('../../../../core/gameplay').ModId>;
  energy?: boolean;
}

export interface Frame {
  t: number; // seconds since clip start
  camera: PerspectiveCamera; // set position, lookAt, rotateZ, updateMatrixWorld each frame
  head: Vector3; // world centre, no helmet offset
  ribs: Vector3; // world centre of rib cage
  back: Vector3; // world surface of upper back
}

export interface Clip {
  impact: number; // seconds
  clear?: number; // blade leaves the surface
  duration: number;
  /** Horizontal camera position at release, also the capsule placement tested by the game. */
  exit: Vector3;
  build(kit: Kit, root: Group, view: Group, equipment?: Equipment): (frame: Frame) => void;
  // root in world space, view parented to camera. Both share depth. FOV 66 vertical, 16:9.
}
