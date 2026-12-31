import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ballHidden, ballShaded, metresOf, stepOf, type DepthTiles, type ShadeTiles } from './culling';
import { FlatPass, materialFor, placedPieces, anyPiece, plainMaterial, shareAcrossMeshes } from './drawList';

/** A camera at the origin looking down -Z at 64 by 36 tiles, all of them showing something `far` metres off. */
function tiles(far: number, near = far): DepthTiles {
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 500);
  cam.updateMatrixWorld(true);
  const p = cam.projectionMatrix.elements, data = new Uint16Array(64 * 36 * 2);
  for (let i = 0; i < data.length; i += 2) { data[i] = stepOf(far) + 1; data[i + 1] = stepOf(near); }
  return { data, columns: 64, rows: 36, view: cam.matrixWorldInverse.clone(), eye: new THREE.Vector3(), tanX: 1 / p[0]!, tanY: 1 / p[5]!, across: 64, up: 36, near: 0.05 };
}
const EYE = new THREE.Vector3();

describe('what is hidden by the world', () => {
  it('packs distances to within a thousandth', () => {
    for (const d of [0.05, 0.7, 4, 33, 480]) expect(Math.abs(metresOf(stepOf(d)) / d - 1)).toBeLessThan(1e-3);
  });

  it('hides a body behind a wall and never one in front of it, beside the picture or poking through', () => {
    const wall = tiles(5);
    expect(ballHidden(wall, 0, 0, -9, 1, EYE)).toBe(true);
    expect(ballHidden(wall, 0, 0, -3, 1, EYE)).toBe(false);
    expect(ballHidden(wall, 0, 0, -5.9, 1, EYE)).toBe(false);
    expect(ballHidden(wall, 0, 0, 4, 1, EYE)).toBe(false);
    expect(ballHidden(wall, 30, 0, -9, 1, EYE)).toBe(false);
  });

  it('draws what can be seen through one open tile', () => {
    const wall = tiles(5);
    // A window in the middle of the wall.
    wall.data[(18 * 64 + 32) * 2] = stepOf(80);
    expect(ballHidden(wall, 0, 0, -9, 1, EYE)).toBe(false);
    expect(ballHidden(wall, -5, 0, -9, 1, EYE)).toBe(true);
  });

  it('looks wider the further the eye has moved, and gives up past a door frame close by', () => {
    const wall = tiles(5);
    // A window 80 cm to the side: out of line with him from here, in line from 90 cm that way.
    wall.data[(18 * 64 + 37) * 2] = stepOf(80);
    expect(ballHidden(wall, 0, 0, -9, 0.6, EYE)).toBe(true);
    expect(ballHidden(wall, 0, 0, -9, 0.6, new THREE.Vector3(0.9, 0, 0))).toBe(false);
    expect(ballHidden(tiles(5, 0.3), 0, 0, -9, 0.6, new THREE.Vector3(0.4, 0, 0))).toBe(false);
  });
});

describe('what stands in the shade already', () => {
  const shade = (depth: number): ShadeTiles => ({ data: new Uint16Array(32 * 32 * 2).fill(Math.ceil(depth * 65535)), size: 32, across: 1 / 100, along: 1 / 100,
    // Light straight down on a hundred metres of ground.
    toMap: new THREE.Matrix4().set(0.01, 0, 0, 0.5, 0, 0, 0.01, 0.5, 0, -0.01, 0, 0.5, 0, 0, 0, 1) });

  it('leaves out what a roof covers, not what stands on it or by its open edge', () => {
    const roof = shade(0.4); // 10 m up
    expect(ballShaded(roof, 0, 1, 0, 1)).toBe(true);
    expect(ballShaded(roof, 0, 11, 0, 1)).toBe(false);
    expect(ballShaded(roof, 0, 9.6, 0, 1)).toBe(false);
    roof.data[(16 * 32 + 16) * 2] = 65535;
    expect(ballShaded(roof, 1, 1, 1, 1)).toBe(false);
    expect(ballShaded(roof, 30, 1, 0, 1)).toBe(true);
    expect(ballShaded(roof, 49.8, 1, 0, 1)).toBe(false);
  });
});

describe('one material on several kinds of mesh', () => {
  it('gives each kind a view that follows the material and goes with it', () => {
    const g = new THREE.BoxGeometry(), m = shareAcrossMeshes(new THREE.MeshStandardMaterial({ color: 0xff0000 }));
    const plain = new THREE.Mesh(g, m), many = new THREE.InstancedMesh(g, m, 2);
    expect(materialFor(m, plain, g)).toBe(m);
    const view = materialFor(m, many, g) as THREE.MeshStandardMaterial;
    expect(view).not.toBe(m);
    expect(materialFor(m, many, g)).toBe(view);
    expect(materialFor(m, plain, g)).toBe(m);
    expect(view.id).not.toBe(m.id);
    expect(plainMaterial(view)).toBe(m);
    m.roughness = 0.31;
    m.needsUpdate = true;
    expect(view.roughness).toBe(0.31);
    expect(view.version).toBe(m.version);
    let freed = 0;
    view.addEventListener('dispose', () => { freed++; });
    m.dispose();
    expect(freed).toBe(1);
  });

  it('leaves a material alone that nobody said is shared', () => {
    const g = new THREE.BoxGeometry(), m = new THREE.MeshStandardMaterial();
    materialFor(m, new THREE.Mesh(g, m), g);
    expect(materialFor(m, new THREE.InstancedMesh(g, m, 1), g)).toBe(m);
  });
});

it('draws a flat list without the children, and puts them back even when a draw throws', () => {
  const scene = new THREE.Scene(), body = new THREE.Mesh(), hat = new THREE.Mesh(), light = new THREE.PointLight();
  body.add(hat);
  scene.add(body, light);
  let seen: THREE.Object3D[] = [], under = -1;
  const renderer = { render: (s: THREE.Scene) => { seen = [...s.children]; under = body.children.length; throw new Error('lost'); } } as unknown as THREE.WebGLRenderer;
  expect(() => new FlatPass().render(renderer, scene, new THREE.Camera(), [light], [body])).toThrow('lost');
  expect(seen).toEqual([light, body]);
  expect(under).toBe(0);
  expect(body.children).toEqual([hat]);
  expect(scene.children).toEqual([body, light]);
});

it('tests loose pieces one by one and skips empty slots', () => {
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5), new THREE.MeshBasicMaterial(), 3);
  placedPieces(mesh);
  mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
  mesh.setMatrixAt(1, new THREE.Matrix4().makeTranslation(4, 0, 0));
  mesh.setMatrixAt(2, new THREE.Matrix4().makeTranslation(0, 7, 0).scale(new THREE.Vector3(2, 2, 2)));
  const asked: number[][] = [];
  expect(anyPiece(mesh, (x, y, z, r) => { asked.push([x, y, z, Math.round(r * 10) / 10]); return y > 5; })).toBe(true);
  expect(asked).toEqual([[4, 0, 0, 0.6], [0, 7, 0, 1.1]]);
});
