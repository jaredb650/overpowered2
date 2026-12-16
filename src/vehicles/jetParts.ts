import * as THREE from 'three';
import { ModelBuilder } from '../progression/modelkit';
import { jetSkin, swingWing, type JetSkin } from './jetSkins';

/** Stored in aircraft space, except the Lancer's wings, which use their live pivots.
 * Each loose piece spins about its own centre. No damage to cached flight geometry. */
export function jetParts(kind: JetSkin) {
  const builders = {
    core: new ModelBuilder(),
    port: new ModelBuilder(),
    starboard: new ModelBuilder(),
    tail: new ModelBuilder(),
    nose: new ModelBuilder(),
    engineL: new ModelBuilder(),
    engineR: new ModelBuilder(),
  };
  jetSkin(kind, builders);
  if (kind === 'lancer') {
    swingWing(builders.port, 1);
    swingWing(builders.starboard, -1);
  }
  return Object.entries(builders).map(([name, builder]) => {
    const geometry = builder.solidGeometry()!;
    if (kind === 'warthog') geometry.scale(0.68, 0.68, 0.68);
    geometry.computeBoundingBox();
    const center = geometry.boundingBox!.getCenter(new THREE.Vector3());
    geometry.translate(-center.x, -center.y, -center.z);
    const pivot = kind === 'lancer' ? (name === 'port' ? 1 : name === 'starboard' ? -1 : 0) : 0;
    return { name, geometry, center, pivot };
  });
}
