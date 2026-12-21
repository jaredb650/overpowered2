import * as THREE from 'three';
import { HumanoidBone as B } from '../../../../characters/rig';
import type { CharacterInstance } from '../../../../core/contracts';
import type { MaimState } from '../../../../enemies/Enemy';

// A pair of counter-rotating rock cutters. The wrist fixes the axis, so the bits still line up with a bent elbow.
export function fitAugers(c: CharacterInstance) {
  const iron = new THREE.MeshStandardMaterial({ color: 0x333b43, metalness: 0.65, roughness: 0.52 });
  const paint = new THREE.MeshStandardMaterial({ color: 0xd38932, metalness: 0.36, roughness: 0.56 });
  const carbide = new THREE.MeshStandardMaterial({ color: 0xbac6ce, metalness: 0.75, roughness: 0.36 });
  const lamp = new THREE.MeshBasicMaterial();
  const geometries = new Set<THREE.BufferGeometry>();
  function fit(parent: THREE.Object3D, g: THREE.BufferGeometry, mat: THREE.Material, y: number) {
    const part = new THREE.Mesh(g, mat);
    geometries.add(g);
    part.position.y = y;
    parent.add(part);
    return part;
  }
  const cuff = new THREE.CylinderGeometry(0.31, 0.22, 0.34, 10);
  const seal = new THREE.CylinderGeometry(0.325, 0.325, 0.045, 16);
  const bearing = new THREE.CylinderGeometry(0.29, 0.345, 0.13, 12);
  const cone = new THREE.CylinderGeometry(0.065, 0.31, 0.55, 12);
  const bit = new THREE.CylinderGeometry(0.025, 0.088, 0.15, 6);
  const tooth = new THREE.CylinderGeometry(0.033, 0.075, 0.14, 5);
  geometries.add(tooth);
  function cutter(side: 1 | -1) {
    const forearm = c.bones[side === 1 ? B.foreArmL : B.foreArmR]!;
    const wrist = c.bones[side === 1 ? B.handL : B.handR]!.position;
    const socket = new THREE.Group();
    socket.position.copy(wrist);
    socket.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), wrist.clone().normalize());
    forearm.add(socket);
    fit(socket, cuff, paint, -0.06);
    fit(socket, seal, lamp, 0.1);
    fit(socket, bearing, iron, 0.18);
    const rotor = new THREE.Group();
    socket.add(rotor);
    fit(rotor, cone, iron, 0.5);
    fit(rotor, bit, carbide, 0.83);
    // Two interleaved helical flights carry the picks, from the wide heel down to the pilot bit.
    const teeth = new THREE.InstancedMesh(tooth, carbide, 20);
    const toothPose = new THREE.Object3D();
    for (let j = 0; j < 2; j++) {
      const path: THREE.Vector3[] = [];
      for (let i = 0; i <= 36; i++) {
        const u = i / 36, a = side * u * 7.8 + j * Math.PI;
        const r = 0.315 - 0.207 * u;
        const point = new THREE.Vector3(r * Math.cos(a), 0.27 + 0.45 * u, r * Math.sin(a));
        path.push(point);
        if (i % 4) continue;
        toothPose.position.copy(point);
        toothPose.rotation.set(0, -a, -1.05, 'YXZ');
        toothPose.updateMatrix();
        teeth.setMatrixAt(j * 10 + i / 4, toothPose.matrix);
      }
      fit(rotor, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 36, 0.041, 6), paint, 0);
    }
    rotor.add(teeth);
    return { socket, rotor, teeth };
  }
  const left = cutter(1), right = cutter(-1);
  const visor = new THREE.Group();
  c.bones[B.head]!.add(visor);
  visor.position.set(0, 0.13, 0.19);
  // The recessed work light above the goggles goes white when the clutch overheats.
  fit(visor, new THREE.CylinderGeometry(0.112, 0.135, 0.12, 8), iron, 0.075).rotation.x = Math.PI / 2;
  const lens = fit(visor, new THREE.CircleGeometry(0.086, 12), lamp, 0.075);
  lens.position.z = 0.063;
  let spin = 0;
  return {
    lens, bits: [left.socket, right.socket],
    update(dt: number, maim: MaimState, powered: boolean, vent: boolean) {
      left.socket.visible = maim.offArm;
      right.socket.visible = maim.gunArm;
      visor.visible = maim.head;
      spin = THREE.MathUtils.damp(spin, vent ? 0 : powered ? 21 : 1.6, vent ? 12 : 5, dt);
      left.rotor.rotation.y += spin * dt;
      right.rotor.rotation.y -= spin * dt;
      if (vent) lamp.color.setRGB(2.5, 4.5, 5);
      else lamp.color.setRGB(powered ? 4 : 1.3, 0.24 + spin * 0.025, 0.035);
    },
    dispose() {
      for (const o of [left.socket, right.socket, visor]) o.removeFromParent();
      left.teeth.dispose();
      right.teeth.dispose();
      for (const g of geometries) g.dispose();
      for (const m of [iron, paint, carbide, lamp]) m.dispose();
    },
  };
}
