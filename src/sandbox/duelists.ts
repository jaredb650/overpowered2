/**
 * The two swordsmen on a grey stage (docs/notes/duelists.md).
 *
 *   /?sandbox=duelists                                 both, side by side. view=front|three|side|back|backthree
 *   &only=ot_retainer|ot_incumbent                     one of them; also view=head|headthree|close
 *   &strip=slot,slot | &strip=all                      with those pieces shot off
 *   &compare=trooper                                   others beside him, for size
 *   &clip=<name>                                       a move (enemies/outpost/overtime/bosses/duel/clips.ts), over and over
 *   &hot=1                                             the edge alight
 *   &sil=1                                             flat black on white
 *
 * window.__duel drives it from a script: step(dt), view(name), clip(name), at(seconds).
 */
import * as THREE from 'three';
import { createRenderSystem, type Renderer } from '../render';
import { makeCtx, runLoop } from './harness';
import { createCharacterLibrary } from '../characters/index';
import type { Character } from '../characters/Character';
import type { HumanoidAnimator } from '../characters/animation/index';
import type { BakedLight, LocomotionInput } from '../core/contracts';
import { HumanoidBone as B } from '../characters/rig';
import { BLADE_IDS, isBladeId } from '../characters/blade/ids';
import { bladeLook } from '../characters/blade/kit';

export default async function duelists(params: URLSearchParams): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const render = (await createRenderSystem(canvas)) as Renderer;
  const ctx = makeCtx({ render });
  render.init(ctx);
  const lib = createCharacterLibrary(ctx);
  ctx.characters = lib;

  const floorMat = render.materials.world('concreteDark');
  const wallMat = new THREE.MeshBasicMaterial({ color: params.get('bg') === 'dark' ? 0x14171c : 0x858d98, fog: false });
  const slab = (c: [number, number, number], h: [number, number, number], m: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(h[0] * 2, h[1] * 2, h[2] * 2), m);
    mesh.position.set(...c);
    mesh.receiveShadow = true;
    render.scene.add(mesh);
  };
  slab([0, -0.5, 0], [60, 0.5, 40], floorMat);
  slab([0, 12, -9], [80, 12, 0.2], wallMat);
  const lights: BakedLight[] = [
    { position: new THREE.Vector3(-4, 3.4, 5), color: 0xf0f4ff, intensity: 150, radius: 24 },
    { position: new THREE.Vector3(6, 2.8, 4), color: 0xc4d4ff, intensity: 110, radius: 20 },
    { position: new THREE.Vector3(0, 1.4, 7), color: 0xd8e4ff, intensity: 90, radius: 20 },
    { position: new THREE.Vector3(-7, 4, -4), color: 0x9fc4ff, intensity: 130, radius: 20 },
    { position: new THREE.Vector3(8, 4, -3), color: 0x9fc4ff, intensity: 110, radius: 20 },
  ];
  await render.bakeLightVolume({
    bounds: new THREE.Box3(new THREE.Vector3(-30, -1, -10), new THREE.Vector3(30, 14, 22)),
    lights, isSolid: (_x, y, z) => y < 0 || z < -8.8, voxelSize: 1.5,
  });
  render.passes.fog = false;

  const only = params.get('only');
  const compare = (params.get('compare') ?? '').split(',').filter(Boolean);
  const ids = only ? [only, ...compare] : [...BLADE_IDS, ...compare];
  await lib.load([...ids]);
  const gap = 1.75, live: Character[] = [];
  ids.forEach((id, i) => {
    const c = lib.spawn(id) as unknown as Character;
    c.root.position.set((i - (ids.length - 1) / 2) * gap, 0, 0);
    c.anim.treadmill = true;
    render.scene.add(c.root);
    live.push(c);
  });
  const strip = (params.get('strip') ?? '').split(',').filter(Boolean);
  for (const c of live) {
    const look = bladeLook(c);
    if (!look) continue;
    look.hot.visible = params.has('hot') || look.id === 'ot_incumbent';
    for (const [slot, m] of look.look.plates) if (strip.includes('all') || strip.includes(slot)) m.mesh.visible = false;
  }

  const focus = live[0]!;
  const clips = await import('../enemies/outpost/overtime/bosses/duel/clips').catch(() => null);
  let turn = 0;
  const view = (name: string) => {
    const cam = render.camera;
    const set = (fov: number, px: number, py: number, pz: number, ty: number, tx = 0) => {
      cam.fov = fov;
      cam.updateProjectionMatrix();
      cam.position.set(px, py, pz);
      cam.lookAt(tx, ty, 0);
    };
    turn = name === 'three' || name === 'headthree' || name === 'close' ? 0.6 : name === 'back' ? Math.PI : name === 'backthree' ? Math.PI - 0.62 : name === 'side' ? Math.PI / 2 : 0;
    if (params.has('yaw')) turn = Number(params.get('yaw'));
    for (const c of live) {
      c.root.rotation.y = turn;
      (c.anim as unknown as HumanoidAnimator).resetFeet?.();
    }
    const h = focus.rig.height;
    if (live.length > 1) return set(26, 0, 1.5, 5.6 + live.length * 1.1, 1.18);
    if (name.startsWith('head')) return set(24, 0, h * 0.95, h * 0.94, h * 0.93);
    if (name === 'close') return set(28, 0, h * 0.82, h * 1.25, h * 0.76);
    set(Number(params.get('fov') ?? 27), 0, h * 0.62, h * Number(params.get('dist') ?? 2.9), h * 0.56);
  };

  const loco: LocomotionInput = { speed: Number(params.get('speed') ?? 0), moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true };
  let clipName = params.get('clip') ?? '', clock = 0;
  const target = new THREE.Vector3(0, 1.4, 3);
  const start = (name: string) => {
    clipName = name;
    clock = 0;
    for (const c of live) {
      const look = bladeLook(c);
      const clip = look && clips?.clipFor(look.id, name);
      const anim = c.anim as unknown as HumanoidAnimator;
      if (clip && look) {
        target.set(Math.sin(c.root.rotation.y), 1.5, Math.cos(c.root.rotation.y)).multiplyScalar(3).add(c.root.position).setY(1.5);
        anim.scriptPosture(clips!.FOOTING[look.id], 8);
        anim.playMove(clip, { mix: 0.1, target, sword: clips!.swordOpts(look) });
      } else anim.endMove?.(0.1);
    }
  };
  const step = (dt: number) => {
    clock += dt;
    for (const c of live) {
      c.anim.setLocomotion(loco);
      c.anim.update(dt, 0);
      if (clipName && !(c.anim as unknown as HumanoidAnimator).move) start(clipName);
    }
  };
  view(params.get('view') ?? 'three');
  if (clipName) start(clipName);
  for (let i = 0; i < 40; i++) step(1 / 60);
  view(params.get('view') ?? 'three');
  if (clipName) start(clipName);

  let paused = params.has('t');
  if (paused) for (let i = 0; i < Math.round(Number(params.get('t')) * 60); i++) step(1 / 60);
  (window as unknown as Record<string, unknown>).__duel = {
    pause: () => { paused = true; }, play: () => { paused = false; }, step, view, clip: start, chars: live, THREE,
    length: (name: string) => { const c = clips?.clipFor(bladeLook(live[0]!)!.id, name); return c ? c.keys[c.keys.length - 1]!.t : 0; },
    bone: (i: number) => live[0]!.bones[i]!.getWorldPosition(new THREE.Vector3()), B, isBladeId,
  };

  let silhouette: (() => void) | null = null;
  if (params.has('sil')) {
    const over = document.createElement('canvas');
    over.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:5;';
    document.body.appendChild(over);
    const plain = new THREE.WebGLRenderer({ canvas: over, antialias: true, preserveDrawingBuffer: true });
    plain.setSize(window.innerWidth, window.innerHeight, false);
    plain.setClearColor(0xffffff);
    const only3d = new THREE.Scene();
    only3d.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });
    for (const c of live) only3d.add(c.root);
    silhouette = () => plain.render(only3d, render.camera);
  }
  runLoop(ctx, () => {
    if (!paused) step(ctx.time.realDt);
    render.render();
    silhouette?.();
  });
}
