/**
 * What an Elite specialist draws in the world and not on his body: the Preacher's sermon, a red ring with a knee-high
 * curtain of light that runs out across the floor to the edge of his reach, so it reads from eye level too. Used by the
 * host (specialists.ts) and by a guest's copy (net/world/overtimeTroops.ts).
 */
import * as THREE from 'three';
import type { Ctx } from '../../../core/contracts';

const SECONDS = 1.6;
const POOL = 2;

interface Ring {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  age: number;
  radius: number;
}

export interface SermonRings {
  start(ctx: Ctx, at: THREE.Vector3, radius: number): void;
  update(dt: number): void;
  clear(): void;
  /** Rings running now (tests). */
  readonly live: number;
}

export function sermonRings(): SermonRings {
  const rings: Ring[] = [];
  let next = 0;

  const make = (): Ring => {
    const material = new THREE.MeshBasicMaterial({
      color: 0xff1a0c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, vertexColors: true,
    });
    const flat = new THREE.RingGeometry(0.92, 1, 72, 1).rotateX(-Math.PI / 2);
    flat.setAttribute('color', new THREE.BufferAttribute(new Float32Array(flat.getAttribute('position').count * 3).fill(1), 3));
    const mesh = new THREE.Mesh(flat, material);
    mesh.name = 'sermonRing';
    mesh.frustumCulled = false;
    mesh.visible = false;
    // The curtain: bright at the floor, nothing at its top.
    const wall = new THREE.CylinderGeometry(1, 1, 0.6, 72, 1, true).translate(0, 0.3, 0);
    const at = wall.getAttribute('position');
    const colors = new Float32Array(at.count * 3);
    for (let i = 0; i < at.count; i++) colors.fill(at.getY(i) < 0.1 ? 0.55 : 0, i * 3, i * 3 + 3);
    wall.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const curtain = new THREE.Mesh(wall, material);
    curtain.frustumCulled = false;
    mesh.add(curtain);
    return { mesh, age: SECONDS, radius: 1 };
  };

  return {
    get live() {
      return rings.filter(r => r.mesh.visible).length;
    },
    start(ctx, at, radius) {
      const scene = ctx.render?.scene;
      if (!scene) return;
      if (rings.length < POOL) rings.push(make());
      const ring = rings[next++ % rings.length]!;
      ring.age = 0;
      ring.radius = radius;
      ring.mesh.position.set(at.x, at.y + 0.12, at.z);
      ring.mesh.scale.set(0.5, 1, 0.5);
      ring.mesh.visible = true;
      if (ring.mesh.parent !== scene) scene.add(ring.mesh);
    },
    update(dt) {
      for (const ring of rings) {
        if (!ring.mesh.visible) continue;
        ring.age += dt;
        const t = Math.min(1, ring.age / SECONDS);
        const r = Math.max(0.5, ring.radius * (1 - (1 - t) ** 2));
        ring.mesh.scale.set(r, 1, r);
        ring.mesh.material.opacity = 0.85 * (1 - t * t);
        if (t >= 1) ring.mesh.visible = false;
      }
    },
    clear() {
      for (const ring of rings) {
        ring.mesh.visible = false;
        ring.mesh.removeFromParent();
      }
    },
  };
}
