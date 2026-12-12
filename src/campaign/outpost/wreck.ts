import * as THREE from 'three';
import { HumanoidBone as H } from '../../characters/rig';
import type { Ctx } from '../../core/contracts';
import { WRECK } from '../../world/map/outpost/plan';

/** The Commander kept the boots. A worn sock follows the ankle round to a flattened toe. */
function sock(): THREE.BufferGeometry {
  const profile = [
    [0.041, 0.12], [0.05, 0.092], [0.046, 0.085], [0.049, 0.08], [0.044, 0.06],
    [0.047, 0.03], [0.045, 0.006], [0.051, -0.018], [0.055, -0.052],
    [0.046, -0.089], [0.043, -0.12], [0.05, -0.16], [0.047, -0.195], [0.032, -0.214], [0, -0.22],
  ] as const;
  const geo = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)).reverse(), 16);
  const pos = geo.getAttribute('position');
  const colors = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const bend = THREE.MathUtils.smoothstep(-y, 0, 0.12);
    const z = pos.getZ(i);
    pos.setXYZ(i, pos.getX(i), y * (1 - bend) + (-0.053 + z * 0.72) * bend, z * (1 - bend) - (y + 0.045) * bend);
    const value = y < -0.19 || Math.abs(y - 0.085) < 0.002 ? 0.08 : 0.19;
    colors.setXYZ(i, value, value * 0.88, value * 0.72);
  }
  geo.setAttribute('color', colors);
  geo.computeVertexNormals();
  return geo;
}

/** Soft contact on the deck beneath the pack, helmet and limbs. Only the moon casts a real shadow. */
function contact(): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!;
  const shade = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  shade.addColorStop(0, '#090606bf');
  shade.addColorStop(0.55, '#09060670');
  shade.addColorStop(1, '#09060600');
  g.fillStyle = shade;
  g.setTransform(108, 0, 0, -108, 128, 226);
  function oval(x: number, y: number, w: number, h: number, angle = 0): void {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.scale(w, h);
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  }
  oval(0.03, 1.21, 0.4, 0.69);
  oval(0.12, 1.68, 0.23, 0.23);
  oval(-0.14, 0.49, 0.16, 0.62, -0.09);
  oval(0.22, 0.48, 0.23, 0.6, 0.12);
  oval(0.48, 1.23, 0.14, 0.43, 0.77);
  oval(-0.34, 1.19, 0.13, 0.44, -0.36);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(256 / 108, 256 / 108),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }));
  plane.position.set(0, 98 / 108, -0.14);
  return plane;
}

/** One motionless actor for both films and the playable wreck, outside the combat and corpse pools. */
export function placeContractor(ctx: Ctx): () => void {
  const body = ctx.characters.spawn('contractor');
  const { root, bones: b } = body;
  root.name = 'wreck-contractor';
  root.position.set(85.94, WRECK.deck + 0.145, 84.31);
  root.rotation.set(-Math.PI / 2, -2.18, 0, 'YXZ');
  // Weight on the pack, helmet rolled towards the open side. One knee has fallen out sideways.
  b[H.spine]!.rotation.set(0.09, -0.04, -0.1);
  b[H.chest]!.rotation.set(-0.08, 0.11, 0.06);
  b[H.neck]!.rotation.set(-0.15, 0.34, -0.09);
  b[H.head]!.rotation.set(0.1, 0.54, -0.05);
  b[H.upperArmL]!.rotation.set(0.04, 0.25, 0.78);
  b[H.foreArmL]!.rotation.set(-0.24, 0.18, -0.56);
  b[H.handL]!.rotation.set(0.3, 0.8, 0.15);
  b[H.upperArmR]!.rotation.set(0.41, -0.13, -0.32);
  b[H.foreArmR]!.rotation.set(-0.32, -0.18, 0.47);
  b[H.handR]!.rotation.set(0.07, -0.46, 0.22);
  b[H.thighL]!.rotation.set(-0.5, 0.88, 0.24, 'ZYX');
  b[H.shinL]!.rotation.x = 1.16;
  b[H.footL]!.rotation.set(0.33, -0.14, 0.1);
  b[H.thighR]!.rotation.set(-0.01, -0.32, -0.09);
  b[H.shinR]!.rotation.x = 0.14;
  b[H.footR]!.rotation.set(0.39, -0.34, -0.05);
  const knit = sock();
  const cloth = ctx.render.materials.patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  for (const foot of [H.footL, H.footR]) body.standIn?.(foot, new THREE.Mesh(knit, cloth));
  const shadow = contact();
  root.add(shadow);
  body.setBonesFrozen?.(true);
  root.updateMatrixWorld(true);
  ctx.render.scene.add(root);
  return () => {
    shadow.removeFromParent();
    shadow.geometry.dispose();
    shadow.material.map?.dispose();
    shadow.material.dispose();
    body.release();
    knit.dispose();
    cloth.dispose();
  };
}
