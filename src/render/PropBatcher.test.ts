import * as THREE from 'three';
import { expect, it } from 'vitest';
import { BATCHED_PROP_LAYER, PropBatcher } from './PropBatcher';

function fixture() {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const batcher = new PropBatcher();
  const root = new THREE.Group();
  scene.add(root, batcher.group);
  const prop = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  prop.position.z = -5;
  prop.castShadow = true;
  prop.layers.enable(4);
  root.add(prop);
  batcher.register(prop);
  scene.updateMatrixWorld();
  batcher.sync(scene, camera);
  const batch = batcher.group.children[0] as THREE.InstancedMesh;
  const casters: THREE.Object3D[] = [];
  const draw = () => {
    casters.length = 0;
    batcher.beginFrame();
    scene.updateMatrixWorld();
    scene.traverseVisible(o => { if (o.userData.autoBatch) batcher.collect(o); });
    batcher.syncCollected(scene, camera, casters);
  };
  return { scene, camera, root, prop, batch, batcher, casters, draw };
}

it('batches only registered visible sources and emits the current shadow batch once', () => {
  const { root, prop, batch, batcher, casters, draw } = fixture();
  const clone = prop.clone();
  clone.layers.set(0);
  root.add(clone);
  const version = batch.instanceMatrix.version;
  draw();
  expect(batch.count).toBe(1);
  expect(batch.instanceMatrix.version).toBe(version);
  expect(casters).toEqual([batch]);
  expect(prop.layers.isEnabled(0)).toBe(false);
  expect(prop.layers.isEnabled(4)).toBe(true);
  expect(clone.layers.isEnabled(0)).toBe(true);
  root.visible = false;
  draw();
  expect(batch.visible).toBe(false);
  expect(batch.count).toBe(0);
  expect(casters).toHaveLength(0);
  expect(prop.layers.isEnabled(0)).toBe(true);
  root.visible = true;
  prop.position.x = 1;
  draw();
  expect(batch.instanceMatrix.version).toBeGreaterThan(version);
  expect(batch.instanceMatrix.getX(0)).toBe(1);
  expect(batch.instanceMatrix.array[12]).toBe(1);
  batcher.dispose();
  expect(prop.layers.isEnabled(BATCHED_PROP_LAYER)).toBe(false);
  expect(prop.layers.isEnabled(4)).toBe(true);
});

it('keeps offscreen casters, skips non-casters and uploads every visible transform after movement', () => {
  const { prop, root, batcher, batch, draw } = fixture();
  const other = prop.clone();
  other.layers.set(0);
  other.position.z = 5;
  root.add(other);
  batcher.register(other);
  draw();
  expect(batch.count).toBe(2);
  other.castShadow = false;
  draw();
  expect(batch.count).toBe(1);
  expect(batcher.group.children.filter(o => o.visible)).toEqual([batch]);
  other.castShadow = true;
  other.position.set(-1, 0, -5);
  prop.position.x = 0.3;
  draw();
  expect(batch.count).toBe(2);
  expect(Array.from(batch.instanceMatrix.array.slice(0, 32))).toEqual(
    [...prop.matrixWorld.elements, ...other.matrixWorld.elements].map(Math.fround));
  batcher.dispose();
});

it('restores a deformed, detached or unregistered prop even if released after collection', () => {
  const { scene, root, camera, prop, batch, batcher, draw } = fixture();
  prop.userData.deformed = true;
  draw();
  expect(prop.layers.isEnabled(0)).toBe(true);
  expect(batch.visible).toBe(false);
  prop.userData.deformed = false;
  draw();
  expect(batch.visible).toBe(true);
  batcher.beginFrame();
  batcher.collect(prop);
  prop.removeFromParent();
  batcher.syncCollected(scene, camera);
  expect(batch.visible).toBe(false);
  root.add(prop);
  draw();
  batcher.unregister(prop);
  draw();
  expect(batch.visible).toBe(false);
  expect(prop.layers.isEnabled(0)).toBe(true);
  expect(prop.layers.isEnabled(4)).toBe(true);
  batcher.dispose();
});
