import { readdirSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FlatPass, materialFor, placedPieces, anyPiece, plainMaterial, shareAcrossMeshes } from './drawList';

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

// A question the page must have answered (a readback, a fence, the last error) waits for all the graphics process has queued. While it
// prepares something new on a Mac that is 50 to 200 ms, and one asked every few frames turned every firefight into a slideshow.
it('asks the graphics card nothing in play that the page would have to wait for', () => {
  const asks = /\.(getBufferSubData|clientWaitSync|fenceSync|readPixels|readRenderTargetPixels)\(/;
  // At load, when the graphics card is lost, or one still picture asked for by name.
  const known = ['contextHealth.ts', 'materials/TextureBaker.ts', 'Renderer.ts'];
  const files = (readdirSync('src/render', { recursive: true }) as string[]).filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts'));
  expect(files.filter(f => asks.test(readFileSync(`src/render/${f}`, 'utf8'))).sort()).toEqual([...known].sort());
  expect(readFileSync('src/render/Renderer.ts', 'utf8').match(new RegExp(asks, 'g'))).toHaveLength(1);
});
