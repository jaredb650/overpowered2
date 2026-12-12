import { readFileSync } from 'node:fs';
import { Bone, DoubleSide, Group, Mesh, MeshBasicMaterial, Raycaster, Skeleton, SkinnedMesh, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { parseModel } from '../../characters/model';
import { HumanoidBone as B } from '../../characters/rig';
import { HelmetCloseup } from '../../gore/stumps/helmet';
import { OpenBack } from './back';

it('seats the spine inside the Juggernaut until the pull and restores the original panel on interruption', () => {
  const raw = readFileSync('public/assets/characters/juggernaut.bin');
  const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const root = new Group();
  const bones = model.meta.skeleton.map(b => {
    const bone = new Bone();
    bone.position.fromArray(b.pos);
    root.add(bone);
    return bone;
  });
  const intact = model.lodsWithCaps[0]!;
  const mesh = new SkinnedMesh(intact), backing = new SkinnedMesh(intact);
  root.add(mesh, backing);
  root.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  const helmet = new HelmetCloseup({ root, mesh, bones });
  const shell = mesh.geometry;
  const back = new OpenBack({ root, mesh });
  bones[B.chest]!.add(back.root);
  back.pose(0, 0, 0, 0);
  back.apply();
  expect(mesh.geometry).toBe(shell);

  back.pose(1, 0, 0, 0);
  back.apply();
  const dent = mesh.geometry;
  expect(dent).not.toBe(shell);
  expect(back.applied).toBe(true);
  back.apply();
  expect(mesh.geometry).toBe(dent);
  expect(backing.geometry).toBe(mesh.geometry);
  // Cast inward through each handhold in bind space. The grip must sit
  // behind the original surface and in front of the recessed panel.
  const material = new MeshBasicMaterial({ side: DoubleSide });
  for (const right of [false, true]) {
    const grip = back.grip(right, new Vector3());
    const ray = new Raycaster(new Vector3(grip.x, grip.y, -1), new Vector3(0, 0, 1));
    const surface = ray.intersectObject(new Mesh(intact, material))[0]!.point.z;
    const floor = ray.intersectObject(new Mesh(mesh.geometry, material))[0]!.point.z;
    expect(grip.z).toBeGreaterThan(surface + 0.08);
    expect(grip.z).toBeLessThan(floor);
    back.pose(1, 1, 0, 0);
    expect(back.grip(right, grip).z).toBeLessThan(surface);
    back.pose(1, 0, 0, 0);
  }

  back.dispose();
  expect(back.applied).toBe(false);
  expect(mesh.geometry).toBe(shell);
  expect(backing.geometry).toBe(shell);
  helmet.dispose();
  expect(mesh.geometry).toBe(intact);
  expect(backing.geometry).toBe(intact);
  expect(back.root.parent).toBeNull();
});

it('keeps the break visible between the two grips through the final twist', () => {
  const back = new OpenBack({ root: new Group(), mesh: new SkinnedMesh() });
  const left = new Vector3(), right = new Vector3();
  // The eye looks across the pack from the neck end as the player leans in.
  const screenRight = new Vector3(0.65, -0.76, 0).normalize();
  for (let i = 0; i <= 20; i++) {
    const gap = i / 20;
    back.pose(1, 1, gap, gap - 1, 1);
    back.grip(false, left);
    back.grip(true, right);
    expect(right.dot(screenRight) - left.dot(screenRight)).toBeGreaterThan(0.1);
  }
  back.dispose();
});
