/**
 * The regular troops' subtypes side by side on a grey stage (docs/notes/troop-variants.md).
 *
 *   /?sandbox=variants&who=rifleman,heavyRifleman,runner&view=three
 *       view: front, three, rthree, side, back    &pose=aim|low|run|stand    &labels=0    &gap=1.5    &fov=24
 *   &who=trooper|gunner|brute|rocketeer            a whole family, the ordinary man first
 *   &rank=conscript|regular|veteran  &helmet=0  &roll=0.3     one rank for everybody
 *   &bandage=1 every wrap a medic has (or a mask of them)  &soak=0..3 how bloody  &patches=1 a patch in each likely place  &stumps=forearmL,shinR  those cut and tied off (characters/bandages.ts)
 *   &men=rifleman:conscript:0:0.2,rifleman:veteran:1:0        id:rank:helmet:roll[:lead], man by man
 *   &close=1  heads and shoulders
 *   &sil=1    black shapes on white, for the outline at range        &far=30    metres to the camera
 */
import { dress, packPatch, stumpBones, TIED, WRAPPABLE } from '../characters/bandages';
import { limbFitFor, placeLimbStump } from '../gore/stumps/limbs';
import * as THREE from 'three';
import { createRenderSystem, type Renderer } from '../render';
import { makeCtx, runLoop } from './harness';
import { createCharacterLibrary } from '../characters/index';
import type { Character } from '../characters/Character';
import type { CharacterLibraryImpl as CharacterLibrary } from '../characters/CharacterLibrary';
import type { HumanoidAnimator } from '../characters/animation/index';
import type { BakedLight, LocomotionInput } from '../core/contracts';
import { dressVariant, loadVariant, variantBody, type DressOptions } from '../characters/variants/dress';
import { VARIANT_IDS, VARIANTS, type RankLook, type VariantId } from '../characters/variants/looks';

const TURN: Record<string, number> = { front: 0, side: Math.PI / 2, three: 0.62, rthree: -0.62, back: Math.PI - 0.45 };

export default async function variants(params: URLSearchParams): Promise<void> {
  const render = (await createRenderSystem(document.getElementById('game') as HTMLCanvasElement)) as Renderer;
  const ctx = makeCtx({ render });
  render.init(ctx);
  const lib = createCharacterLibrary(ctx) as unknown as CharacterLibrary;
  ctx.characters = lib;
  const sil = params.get('sil') === '1';

  const slab = (x: number, y: number, z: number, w: number, h: number, d: number, m: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    render.scene.add(mesh);
  };
  slab(0, -0.5, 0, 120, 1, 80, sil ? new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }) : render.materials.world('concreteDark'));
  slab(0, 12, -9, 160, 24, 0.4, new THREE.MeshBasicMaterial({ color: sil ? 0xffffff : 0x6c7580, fog: false }));
  const light = (x: number, y: number, z: number, color: number, intensity: number): BakedLight => ({ position: new THREE.Vector3(x, y, z), color, intensity, radius: 24 });
  await render.bakeLightVolume({
    bounds: new THREE.Box3(new THREE.Vector3(-30, -1, -10), new THREE.Vector3(30, 14, 22)),
    lights: [light(-4, 3.4, 5, 0xf0f4ff, 190), light(6, 2.8, 4, 0xc4d4ff, 140), light(0, 1.4, 7, 0xd8e4ff, 120), light(-7, 4, -4, 0x9fc4ff, 130), light(8, 4, -3, 0x9fc4ff, 110),
      light(-13, 5, 6, 0xe0eaff, 100), light(13, 5, 6, 0xe0eaff, 100)],
    isSolid: (_x, y, z) => y < 0 || z < -8.8,
    voxelSize: 1.5,
  });
  render.passes.fog = false;

  const whole: DressOptions = { rank: (params.get('rank') ?? 'regular') as RankLook, helmeted: params.get('helmet') !== '0', roll: Number(params.get('roll') ?? 0) };
  const cast: { id: VariantId; o: DressOptions; label: string }[] = params.get('men')
    ? params.get('men')!.split(',').map(s => {
      const [id, rank, helmet, roll, lead] = s.split(':');
      const r = (rank ?? 'regular') as RankLook;
      return { id: id as VariantId, o: { rank: r, helmeted: helmet !== '0', roll: Number(roll ?? 0), lead: lead === 'lead' }, label: `${lead === 'lead' ? 'Team lead' : VARIANTS[id as VariantId].name}, ${r}` };
    })
    : (params.get('who') ?? 'trooper').split(',').flatMap(w => (w in VARIANTS ? [w as VariantId] : VARIANT_IDS.filter(id => VARIANTS[id].family === w)))
      .map(id => ({ id, o: whole, label: VARIANTS[id].name }));

  const gap = Number(params.get('gap') ?? 1.55);
  const pose = params.get('pose') ?? 'aim';
  const black = new THREE.MeshBasicMaterial({ color: 0x000000, fog: false });
  const place = { fit: limbFitFor, place: placeLimbStump, patch: <T extends THREE.MeshStandardMaterial>(m: T): T => render.materials.patch(m) };
  const men: { c: Character; anim: HumanoidAnimator; loco: LocomotionInput & { aiming?: boolean } }[] = [];
  const labels: { at: THREE.Vector3; el: HTMLDivElement }[] = [];
  for (const [i, man] of cast.entries()) {
    await loadVariant(lib, man.id, man.o);
    const c = lib.spawn(variantBody(man.id, man.o)) as unknown as Character;
    c.root.position.set((i - (cast.length - 1) / 2) * gap, 0, 0);
    c.root.rotation.y = TURN[params.get('view') ?? 'three'] ?? 0;
    render.scene.add(c.root);
    await dressVariant(lib, c, man.id, man.o);
    if (sil) c.root.traverse(m => { if ((m as THREE.Mesh).isMesh) (m as THREE.Mesh).material = black; });
    const anim = c.anim as unknown as HumanoidAnimator;
    anim.treadmill = true;
    if (params.has('bandage')) dress(c, { bandages: params.get('bandage') === '1' ? WRAPPABLE : Number(params.get('bandage')), soaks: 0x55555555 * Number(params.get('soak') ?? 1) | 0, patches: [] }, [], place);
    if (params.has('patches')) {
      // One of each place a round is likely to land, at the skin or near it.
      const at = [[3, 0.05, 0.03, 0.05], [2, 0.06, 0.05, 0.16], [1, -0.05, 0.04, 0.14], [5, 0.07, -0.15, 0.05], [9, -0.05, -0.12, 0.04], [11, 0.02, -0.2, 0.09], [15, 0, -0.18, 0.06], [2, -0.07, 0.02, -0.14]] as const;
      dress(c, { bandages: 0, soaks: 0, patches: at.map(([b, x, y, z], i) => packPatch(c.rig, b, x, y, z, params.has('soak') ? Number(params.get('soak')) : i % 4)) }, [], place);
    }
    if (params.has('stumps')) {
      const cuts = params.get('stumps')!.split(',');
      const top = (r: string): number => c.rig.bones.findIndex(b => b.severable && b.region === r);
      render.scene.updateMatrixWorld(true);
      for (const r of cuts) c.spawnSevered(top(r));
      dress(c, { bandages: TIED, soaks: 0, patches: [] }, stumpBones(new Set(cuts)), place);
    }
    men.push({ c, anim, loco: { speed: pose === 'run' ? 4.6 : 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true, aiming: pose === 'aim' } });
    if (params.get('labels') !== '0') {
      const el = document.createElement('div');
      el.textContent = man.label;
      el.style.cssText = `position:fixed;transform:translate(-50%,0);color:${sil ? '#111' : '#eef0f4'};font:600 15px/1.2 system-ui,sans-serif;text-shadow:${sil ? 'none' : '0 1px 3px #000'};pointer-events:none;z-index:10;white-space:nowrap;`;
      document.body.appendChild(el);
      labels.push({ at: new THREE.Vector3(c.root.position.x, -0.1, 0.4), el });
    }
  }

  const cam = render.camera;
  cam.fov = Number(params.get('fov') ?? 22);
  const tall = Math.max(...men.map(m => m.c.rig.height)) * 1.16;
  const tan = Math.tan((cam.fov * Math.PI) / 360);
  const away = params.get('far') ? Number(params.get('far')) : Math.max((cast.length * gap + 0.5) / 2 / (tan * cam.aspect), tall / 2 / tan) + 0.4;
  cam.updateProjectionMatrix();
  cam.position.set(0, tall * 0.56, away);
  cam.lookAt(0, tall * 0.42, 0);
  if (params.get('close') === '1') {
    cam.position.set(0, tall * 0.84, Math.max((cast.length * gap + 0.1) / 2 / (tan * cam.aspect), 0.42 / tan) + 0.3);
    cam.lookAt(0, tall * 0.74, 0);
  }
  const seen = new THREE.Vector3();

  (window as unknown as { __variants: unknown }).__variants = { men, lib, cam, render };
  runLoop(ctx, () => {
    for (const m of men) {
      m.anim.setPosture(pose === 'aim' || pose === 'low' ? 'ready' : 'stand');
      m.anim.setLocomotion(m.loco);
      m.anim.update(ctx.time.dt, 0);
    }
    cam.updateMatrixWorld();
    for (const l of labels) {
      seen.copy(l.at).project(cam);
      l.el.style.left = `${(seen.x * 0.5 + 0.5) * innerWidth}px`;
      l.el.style.top = `${(-seen.y * 0.5 + 0.5) * innerHeight}px`;
    }
    render.render();
  }, () => ({ calls: render.drawCalls(), tris: render.triangles(), count: men.length }));
}
