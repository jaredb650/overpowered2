/**
 * The Brine Hauler on a turntable: `/?sandbox=hauler`. `?yaw=<radians>&pitch=&dist=&at=<x,y,z>` places the camera.
 * `window.__hauler.model` is the drawn rig, `window.__hauler.look(yaw, pitch, dist, x, y, z)` moves the camera.
 */
import * as THREE from 'three';
import { buildHaulerModel, HITCH_BACK, HITCH_LENGTH } from '../campaign/desert/haulerModel';
import { ModelMaterials } from '../progression/modelkit';
import { makeCtx } from './harness';

export default async function hauler(params: URLSearchParams): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(devicePixelRatio);
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xb7a89a);
  const sun = new THREE.DirectionalLight(0xffd9a6, 3.4);
  sun.position.set(14, 18, -16);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16 });
  scene.add(sun, new THREE.HemisphereLight(0xa9bfe6, 0x7a5a3a, 1.5));
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0xb28d5e, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const ctx = makeCtx({ render: { scene, materials: { patch: <T>(m: T): T => m } } as never });
  const model = buildHaulerModel(new ModelMaterials(ctx));
  model.trailer.position.z = HITCH_BACK + HITCH_LENGTH;
  scene.add(model.tractor, model.trailer);

  const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 400);
  const look = (yaw: number, pitch: number, dist: number, x = 0, y = 2, z = 3.5): void => {
    camera.position.set(x + Math.sin(yaw) * Math.cos(pitch) * dist, y + Math.sin(pitch) * dist, z + Math.cos(yaw) * Math.cos(pitch) * dist);
    camera.lookAt(x, y, z);
  };
  const n = (k: string, d: number): number => Number(params.get(k) ?? d);
  const at = (params.get('at') ?? '0,2,3.5').split(',').map(Number);
  look(n('yaw', 2.5), n('pitch', 0.18), n('dist', 19), at[0], at[1], at[2]);
  renderer.setAnimationLoop(() => renderer.render(scene, camera));
  let tris = 0;
  scene.traverse(o => { const g = (o as THREE.Mesh).geometry; if (g) tris += (g.index?.count ?? g.getAttribute('position').count) / 3; });
  Object.assign(window, { __op2: { ctx, stats: () => ({ fps: 60, tris, calls: renderer.info.render.calls }) }, __hauler: { model, look } });
}
