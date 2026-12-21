import * as THREE from 'three';
import { HumanoidBone as B } from '../../../../characters/rig';
import type { CharacterLibraryImpl } from '../../../../characters/CharacterLibrary';
import type { CharacterInstance, Ctx, DamageInfo } from '../../../../core/contracts';

const UP = new THREE.Vector3(0, 1, 0);
const local = new THREE.Vector3();
const incidence = new THREE.Vector3();
const inverse = new THREE.Matrix4();

/** The skin ray hits the capsule behind the doors. Project it back onto the moving mouth of the furnace. */
export function hitsCrucible(core: THREE.Object3D, hit: DamageInfo): boolean {
  core.updateWorldMatrix(true, false);
  inverse.copy(core.matrixWorld).invert();
  local.copy(hit.point).applyMatrix4(inverse);
  incidence.copy(hit.dir).transformDirection(inverse);
  if (incidence.z > -0.2 || local.z < -1.15 || local.z > 0.45) return false;
  local.addScaledVector(incidence, -local.z / incidence.z);
  return local.x ** 2 + local.y ** 2 < 0.56 ** 2;
}

export function dressTitan(ctx: Ctx, c: CharacterInstance) {
  const chest = c.bones[B.chest]!;
  const shoulder = c.bones[B.upperArmR]!;
  const elbow = c.bones[B.foreArmR]!.position;
  const core = new THREE.Group();
  core.name = 'Press crucible';
  core.position.set(0, 0.30, 1.05);
  chest.add(core);
  const iron = new THREE.MeshStandardMaterial({ color: 0x403632, metalness: 0.58, roughness: 0.55 });
  const trim = new THREE.MeshStandardMaterial({ color: 0xb78b5b, metalness: 0.7, roughness: 0.38 });
  const heat = new THREE.MeshBasicMaterial({ color: 0xff5215 });
  const filament = new THREE.MeshBasicMaterial({ color: 0xffdb84 });
  const geometry = new Set<THREE.BufferGeometry>();
  function fit(g: THREE.BufferGeometry, mat: THREE.Material, z: number) {
    const part = new THREE.Mesh(g, mat);
    geometry.add(g);
    part.position.z = z;
    core.add(part);
    return part;
  }
  // A recessed firebox with a rolled lip, a copper seal and two sliding cast-iron cheeks.
  fit(new THREE.CylinderGeometry(0.66, 0.74, 0.31, 16), iron, -0.15).rotation.x = Math.PI / 2;
  fit(new THREE.CircleGeometry(0.55, 32), heat, 0.012);
  fit(new THREE.TorusGeometry(0.55, 0.045, 8, 32), trim, 0.04);
  fit(new THREE.TorusGeometry(0.35, 0.025, 6, 32), filament, 0.028);
  fit(new THREE.TorusGeometry(0.19, 0.075, 8, 16), filament, 0.03);
  const bolt = new THREE.CylinderGeometry(0.042, 0.05, 0.07, 6);
  geometry.add(bolt);
  const studs = new THREE.InstancedMesh(bolt, trim, 12);
  for (let i = 0; i < 12; i++) {
    const a = (i + 0.5) * Math.PI / 6;
    studs.setMatrixAt(i, new THREE.Matrix4().makeRotationX(Math.PI / 2)
      .setPosition(Math.cos(a) * 0.62, Math.sin(a) * 0.62, 0.02));
  }
  core.add(studs);
  const shape = new THREE.Shape();
  shape.moveTo(0.09, -0.2);
  shape.lineTo(0.27, -0.52);
  shape.lineTo(0.45, -0.42);
  shape.lineTo(0.61, -0.16);
  shape.lineTo(0.61, 0.16);
  shape.lineTo(0.45, 0.42);
  shape.lineTo(0.27, 0.52);
  shape.lineTo(0.09, 0.2);
  shape.closePath();
  const cheek = new THREE.ExtrudeGeometry(shape, { depth: 0.065, bevelSize: 0.025, bevelThickness: 0.02, bevelSegments: 2 });
  const left = fit(cheek, iron, 0.125);
  const right = fit(cheek, iron, 0.125);
  right.rotation.z = Math.PI;

  const eye = new THREE.Object3D();
  eye.position.set(0, 0.34, 0.45);
  c.bones[B.head]!.add(eye);
  const spark = new THREE.Object3D();
  spark.position.copy(elbow);
  spark.quaternion.setFromUnitVectors(UP.clone().negate(), elbow.clone().normalize());
  shoulder.add(spark);
  c.setBurnOrigin?.(B.upperArmR, spark.getWorldPosition(new THREE.Vector3()));
  const yoke = new THREE.Group();
  yoke.position.set(0, 0.38, -0.76);
  chest.add(yoke);
  let disposed = false;
  const lib = ctx.characters as CharacterLibraryImpl;
  // The library owns the atlases and the geometry. The anchors are detached even if the load resolves after a reset.
  function mount(id: string, anchor: THREE.Object3D) {
    lib.prop?.(id).then(mesh => {
      if (disposed) return;
      mesh.scale.setScalar(c.rig.height / 1.85);
      anchor.add(mesh);
    }).catch(() => { /* The cut cap and the reactor remain visible if an optional prop failed to stream. */ });
  }
  mount('titanStumpCables', spark);
  mount('titanHoistShackle', yoke);

  let open = 0;
  let flash = 0;
  let time = 0;
  return {
    core, eye, spark,
    hit() { flash = 1; },
    animate(dt: number, vent: boolean, hot: boolean) {
      time += dt;
      flash = Math.max(0, flash - dt * 6);
      open = THREE.MathUtils.damp(open, vent ? 1 : 0, 12, dt);
      left.position.x = 0.1 + 0.37 * open;
      right.position.x = -left.position.x;
      const pulse = 0.08 * Math.sin(time * (hot ? 13 : 5));
      heat.color.setRGB(1.5 + open + flash, 0.12 + pulse + open * 0.3 + flash, 0.01 + flash);
      filament.color.setRGB(3, 1.1 + pulse + open, 0.25 + flash + open * 0.55);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const o of [core, eye, spark, yoke]) o.removeFromParent();
      studs.dispose();
      for (const g of geometry) g.dispose();
      for (const m of [iron, trim, heat, filament]) m.dispose();
    },
  };
}
