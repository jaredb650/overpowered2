/**
 * The Elite Troops on a grey stage, for looking at them.
 *
 *   /?sandbox=elites                                  all eleven side by side. view=front|three|back
 *   /?sandbox=elites&only=elite_brute&view=three      one of them. view: front, three, side, back, head, headthree, close
 *   &compare=bailiffHeavy,trooper                     others beside him (&fov= to close in on the row)
 *   &demo=idle|walk|run|aim|fire|walkfire|reload|hit|kneel|fold|death
 *   &adapt=coating,extinguisher,flashVisor,visorArmour
 *   &helmets=off&plates=off                           bare heads, full shell removed
 *   &stages=1 with only=...                           intact, partly stripped, exposed
 *   &far=1                                            the 30 m read: the line-up seen from 30 m through the game's lens
 *                                                     (`only` too; &fov=6 for a long lens on one man from there)
 *   &sil=1                                            flat black silhouettes on white: what shape alone says
 *
 * window.__elite drives it from a script: step(dt), view(name), demo(name), adapt(list).
 */
import * as THREE from 'three';
import { createRenderSystem, type Renderer } from '../render';
import { makeCtx, runLoop } from './harness';
import { createCharacterLibrary } from '../characters/index';
import type { Character } from '../characters/Character';
import type { HumanoidAnimator } from '../characters/animation/index';
import type { BakedLight, LocomotionInput } from '../core/contracts';
import { HumanoidBone as B } from '../characters/rig';
import { ELITE_IDS, isEliteId } from '../characters/elite/ids';
import { eliteLook, poseEliteWings, setEliteAdaptation, spinEliteBarrels, type EliteAdaptation } from '../characters/elite/kit';

const NAMES: Record<string, string> = {
  elite_trooper: 'Rifleman', elite_smg: 'SMG', elite_lmg: 'Machine gunner', elite_gunner: 'Breacher', elite_brute: 'Heavy gunner',
  elite_rocketeer: 'Ordnance', elite_sniper: 'Marksman', elite_riot: 'Bulwark', elite_warden: 'Corpsman', elite_flamer: 'Pyrotech', elite_advisor: 'Advisor',
};
const ORDER = ['elite_trooper', 'elite_smg', 'elite_gunner', 'elite_lmg', 'elite_brute', 'elite_riot', 'elite_rocketeer', 'elite_sniper', 'elite_warden', 'elite_flamer', 'elite_advisor'] as const;
const WIDTH: Record<string, number> = { elite_brute: 1.55, elite_riot: 2.35, elite_gunner: 1.2, elite_lmg: 1.15, elite_rocketeer: 1.15 };

export default async function elites(params: URLSearchParams): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const render = (await createRenderSystem(canvas)) as Renderer;
  const ctx = makeCtx({ render });
  render.init(ctx);
  const lib = createCharacterLibrary(ctx);
  ctx.characters = lib;

  const floorMat = render.materials.world('concreteDark');
  const wallMat = new THREE.MeshBasicMaterial({ color: params.get('bg') === 'dark' ? 0x14171c : 0x98a0aa, fog: false });
  const slab = (c: [number, number, number], h: [number, number, number], m: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(h[0] * 2, h[1] * 2, h[2] * 2), m);
    mesh.position.set(...c);
    mesh.receiveShadow = true;
    render.scene.add(mesh);
    return mesh;
  };
  slab([0, -0.5, 0], [60, 0.5, 40], floorMat);
  slab([0, 12, -9], [80, 12, 0.2], wallMat);
  const lights: BakedLight[] = [
    { position: new THREE.Vector3(-4, 3.4, 5), color: 0xf0f4ff, intensity: 150, radius: 24 },
    { position: new THREE.Vector3(6, 2.8, 4), color: 0xc4d4ff, intensity: 110, radius: 20 },
    { position: new THREE.Vector3(0, 1.4, 7), color: 0xd8e4ff, intensity: 90, radius: 20 },
    { position: new THREE.Vector3(-7, 4, -4), color: 0x9fc4ff, intensity: 130, radius: 20 },
    { position: new THREE.Vector3(8, 4, -3), color: 0x9fc4ff, intensity: 110, radius: 20 },
    { position: new THREE.Vector3(-13, 5, 6), color: 0xe0eaff, intensity: 80, radius: 24 },
    { position: new THREE.Vector3(13, 5, 6), color: 0xe0eaff, intensity: 80, radius: 24 },
  ];
  await render.bakeLightVolume({
    bounds: new THREE.Box3(new THREE.Vector3(-30, -1, -10), new THREE.Vector3(30, 14, 22)),
    lights,
    isSolid: (_x, y, z) => y < 0 || z < -8.8,
    voxelSize: 1.5,
  });
  render.passes.fog = false;

  // Floor lines that run back under a walking man, so the treadmill reads as ground covered.
  const lines = new THREE.Group();
  const lineMat = new THREE.MeshBasicMaterial({ color: 0x30353d });
  for (let i = -8; i <= 8; i++) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(14, 0.004, 0.035), lineMat);
    l.position.set(0, 0.003, i);
    lines.add(l);
  }
  lines.visible = false;
  render.scene.add(lines);

  const only = params.get('only');
  const stages = only && isEliteId(only) && params.has('stages');
  const compare = stages ? [only, only] : (params.get('compare') ?? '').split(',').filter(Boolean);
  const ids = only ? [only, ...compare] : [...ORDER];
  await lib.load([...ids]);

  const live: Character[] = [];
  const labels: { at: THREE.Vector3; el: HTMLDivElement }[] = [];
  const widths = ids.map(id => (only ? (WIDTH[id] ?? 1.1) + 0.2 : WIDTH[id] ?? 1.08));
  const total = widths.reduce((a, b) => a + b, 0);
  let x = -total / 2;
  ids.forEach((id, i) => {
    const c = lib.spawn(id) as unknown as Character;
    const w = widths[i]!;
    c.root.position.set(only && !compare.length ? 0 : x + w / 2, 0, 0);
    x += w;
    c.root.userData.home = c.root.position.clone();
    c.anim.treadmill = true;
    render.scene.add(c.root);
    live.push(c);
    if (!only || compare.length) {
      const el = document.createElement('div');
      el.textContent = stages ? ['Intact', 'Partly stripped', 'Exposed'][i]! : NAMES[id] ?? id;
      el.style.cssText = 'position:fixed;transform:translate(-50%,0);color:#e8eaee;font:12px/1.2 system-ui,sans-serif;text-align:center;text-shadow:0 1px 2px #000;pointer-events:none;z-index:10;';
      document.body.appendChild(el);
      labels.push({ at: new THREE.Vector3(c.root.position.x, -0.06, 0.4), el });
    }
  });
  const focus = live[0]!;
  const kit = () => live.filter(c => isEliteId(c.archetype));

  const hidden = { helmets: params.get('helmets') === 'off', plates: params.get('plates') === 'off' };
  const stripped = new Set(['front', 'armR', 'forearmR', 'bicepR', 'handR', 'mask', 'outerL', 'thighL', 'kneeL', 'shinL', 'calfL', 'flankR', 'gear']);
  for (const [i, c] of kit().entries()) {
    const look = eliteLook(c)!;
    if (stages) {
      // Leave the sternum and both arm guards visible for the comparison.
      const anim = c.anim as unknown as HumanoidAnimator;
      anim.setGrip(null);
      anim.setCarry(null);
      for (const mesh of [look.gun, look.shield, look.belt]) if (mesh) mesh.visible = false;
    }
    if ((hidden.helmets || (stages && i > 0)) && look.helmet) look.helmet.visible = false;
    for (const [slot, m] of look.plates) {
      if (hidden.plates || (stages && (i === 2 || (i === 1 && stripped.has(slot))))) m.mesh.visible = false;
    }
  }
  const adapt = (list: string[]) => {
    for (const c of kit()) for (const k of ['coating', 'extinguisher', 'flashVisor', 'visorArmour'] as EliteAdaptation[]) setEliteAdaptation(c, k, list.includes(k));
  };
  adapt((params.get('adapt') ?? '').split(',').filter(Boolean));

  // ------------------------------------------------------------------------------------------- the camera
  const aim = (name: string) => {
    const cam = render.camera;
    const set = (fov: number, px: number, py: number, pz: number, tx: number, ty: number, tz: number) => {
      cam.fov = fov;
      cam.updateProjectionMatrix();
      cam.position.set(px, py, pz);
      cam.lookAt(tx, ty, tz);
    };
    const turn = name === 'three' || name === 'headthree' ? 0.62 : name === 'back' ? Math.PI : name === 'backthree' ? Math.PI - 0.62 : name === 'side' ? Math.PI / 2 : 0;
    if (only && params.has('far')) {
      focus.root.rotation.y = turn;
      set(Number(params.get('fov') ?? 75), 0, 1.7, 30, 0, 1.3, 0);
      return;
    }
    if (!only) {
      // The whole line turns on its own feet, so every man is seen from the same angle.
      for (const c of live) c.root.rotation.y = name === 'three' ? 0.62 : name === 'back' ? Math.PI : 0;
      if (params.has('far')) set(Number(params.get('fov') ?? 75), 0, 1.7, 30, 0, 1.2, 0);
      else {
        const half = total / 2 + 0.25;
        const d = half / (Math.tan((13 * Math.PI) / 180) * cam.aspect);
        set(26, 0, 1.55, d, 0, 1.08, 0);
      }
      return;
    }
    if (compare.length) {
      for (const c of live) c.root.rotation.y = turn;
      set(Number(params.get('fov') ?? 26), 0, 1.45, Math.max(5.4, total * 1.5), 0, stages ? 1.06 : 1.15, 0);
      return;
    }
    // One man alone turns on his own feet too: the light and the backdrop stay where they are.
    const h = focus.rig.height;
    focus.root.rotation.y = turn;
    if (name === 'head' || name === 'headthree') {
      focus.root.updateMatrixWorld(true);
      const head = focus.bones[B.head]!.getWorldPosition(new THREE.Vector3());
      const r = (h / 1.85) * 1.12;
      set(24, head.x, head.y + 0.1 * (h / 1.85), head.z + r, head.x, head.y + 0.045 * (h / 1.85), head.z);
      return;
    }
    if (name === 'close') {
      focus.root.rotation.y = 0.45;
      set(28, 0, h * 0.82, h * 1.15, 0, h * 0.7, 0);
      return;
    }
    const wide = focus.archetype === 'elite_riot' ? 1.22 : focus.archetype === 'elite_brute' ? 1.12 : 1;
    const r = h * 2.55 * wide;
    set(26, 0, h * 0.66, r, 0, h * 0.52, 0);
  };

  // A man turned on the spot keeps his feet planted where they were, legs crossed, until they are put under him again.
  const view = (name: string) => {
    aim(name);
    for (const c of live) (c.anim as unknown as HumanoidAnimator).resetFeet?.();
  };

  // ------------------------------------------------------------------------------------------- the demos
  const loco: LocomotionInput = { speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true };
  const flashes: THREE.Mesh[] = [];
  const flashMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.2, 0.7), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide });
  const flashGeo = new THREE.PlaneGeometry(0.2, 0.2);
  flashGeo.rotateY(Math.PI / 2);
  const flashGeo2 = new THREE.CircleGeometry(0.07, 8);
  for (let i = 0; i < live.length; i++) {
    const f = new THREE.Mesh(flashGeo, flashMat);
    f.add(new THREE.Mesh(flashGeo2, flashMat));
    f.visible = false;
    render.scene.add(f);
    flashes.push(f);
  }
  const GAP: Record<string, number> = {
    elite_trooper: 0.1, elite_smg: 0.075, elite_lmg: 0.075, elite_gunner: 0.55, elite_brute: 0.04, elite_riot: 0.12,
    elite_rocketeer: 1.4, elite_sniper: 1.2, elite_warden: 0.12, elite_flamer: 0.1, elite_advisor: 0.065,
  };
  let demo = params.get('demo') ?? 'idle';
  let clock = 0;
  let shotAt = 0;
  let spin = 0;
  let angle = 0;
  let beat = -1;
  const setDemo = (name: string) => {
    demo = name;
    clock = 0;
    shotAt = 0;
    beat = -1;
    for (const c of live) {
      (c.anim as unknown as HumanoidAnimator).setPosture?.('stand');
      (c.anim as unknown as HumanoidAnimator).cancelReload?.();
    }
  };

  const fire = (c: Character, i: number) => {
    c.anim.play('shoot', c.archetype === 'elite_brute' ? 1.8 : 1.2);
    const m = c.muzzle;
    if (!m) return;
    m.updateWorldMatrix(true, false);
    const f = flashes[i]!;
    m.getWorldPosition(f.position);
    m.getWorldQuaternion(f.quaternion);
    f.rotateZ(Math.random() * Math.PI);
    f.scale.setScalar(0.7 + Math.random() * 0.6);
    f.visible = true;
  };

  const step = (dt: number) => {
    clock += dt;
    for (const f of flashes) f.visible = false;
    const walking = demo === 'walk' || demo === 'walkfire';
    // A heavy man's walk is shorter and slower than a rifleman's.
    loco.speed = demo === 'run' ? 5 : walking ? (focus.rig.height > 2.2 || focus.archetype === 'elite_riot' ? 1.5 : 2.2) : 0;
    loco.aimPitch = demo === 'aim' ? Math.sin(clock * 1.7) * 0.28 : 0;
    loco.aimYaw = demo === 'aim' ? Math.sin(clock * 1.1) * 0.5 : 0;
    lines.visible = loco.speed > 0;
    if (lines.visible) {
      lines.rotation.y = focus.root.rotation.y;
      const run = (clock * loco.speed) % 1;
      lines.children.forEach((l, i) => { l.position.z = i - 8 - run; });
    }
    // Firing: from the first moment standing, after the spin-up for the minigun; walkfire opens up part way into the walk.
    const from = demo === 'walkfire' ? 1.0 : 0.15;
    const firing = (demo === 'fire' || demo === 'walkfire') && clock > from;
    const burst = (clock - from) % 2.6 < 1.7;
    live.forEach((c, i) => {
      const anim = c.anim as unknown as HumanoidAnimator;
      if (c.archetype === 'elite_brute') {
        const want = firing && (clock - from) % 3.6 < 2.8;
        spin = want ? Math.min(1, spin + dt / 0.95) : Math.max(0, spin - dt / 1.1);
        angle += spin * 25 * dt;
        spinEliteBarrels(c, angle);
        if (firing && spin >= 1 && clock >= shotAt) fire(c, i);
      } else if (firing && burst && clock >= shotAt) fire(c, i);
      if (demo === 'fold') poseEliteWings(c, clock % 3.2 < 1.6 ? Math.min(1, (clock % 3.2) / 0.35) : Math.max(0, 1 - ((clock % 3.2) - 1.6) / 0.35));
      // The Bulwark's walk: he turns to show the carry from behind, folds his wings for a narrow way and spreads them again.
      if (demo === 'walkfire' && c.archetype === 'elite_riot' && only) {
        c.root.rotation.y = 0.35 + 2.35 * THREE.MathUtils.smoothstep(clock, 1.8, 4.4);
        poseEliteWings(c, clock < 4.6 ? 0 : clock < 5.8 ? Math.min(1, (clock - 4.6) / 0.35) : Math.max(0, 1 - (clock - 5.8) / 0.35));
      }
      if (demo === 'walkfire' && c.archetype === 'elite_brute' && only) c.root.rotation.y = 0.75 + 0.75 * THREE.MathUtils.smoothstep(clock, 3.0, 5.0);
      if (demo === 'reload' && beat < 0) anim.reload?.(c.archetype === 'elite_lmg' ? 2.8 : c.archetype === 'elite_brute' ? 2.4 : 2.0);
      if (demo === 'hit' && Math.floor(clock / 0.7) !== beat) {
        const dir = new THREE.Vector3(Math.sin(beat * 2.1) * 0.4, 0, -1).normalize();
        anim.flinch(B.chest, dir, 0.8);
        if (beat % 3 === 2) anim.play('stagger');
      }
      if (demo === 'kneel') anim.setPosture(clock % 4 < 0.4 ? 'stand' : 'cover');
      if (demo === 'death' && beat < 0 && clock > 0.3) anim.play('deathStumble');
      anim.setLocomotion(loco);
      anim.update(dt, 0);
    });
    if (firing && clock >= shotAt) shotAt = clock + (only ? GAP[focus.archetype] ?? 0.1 : 0.12);
    if (demo === 'reload' && beat < 0) beat = 0;
    else if (demo === 'hit') beat = Math.floor(clock / 0.7);
    else if (demo === 'death' && clock > 0.3) beat = 0;
    if (demo === 'reload' && clock > 3.4) beat = -1, clock = 0;
  };

  // Settle the poses before the first picture.
  for (let i = 0; i < 40; i++) step(1 / 60);
  clock = 0;
  shotAt = 0;
  view(params.get('view') ?? (only ? 'three' : 'front'));
  step(1 / 60);

  let paused = false;
  (window as unknown as Record<string, unknown>).__elite = {
    pause: () => { paused = true; },
    play: () => { paused = false; },
    step,
    view,
    demo: setDemo,
    adapt,
    ids: [...ELITE_IDS],
    chars: live,
  };

  // Silhouettes: the same bodies drawn again by a bare renderer, every surface flat black on white.
  let silhouette: (() => void) | null = null;
  if (params.has('sil')) {
    const over = document.createElement('canvas');
    over.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:5;';
    document.body.appendChild(over);
    const plain = new THREE.WebGLRenderer({ canvas: over, antialias: true, preserveDrawingBuffer: true });
    plain.setPixelRatio(window.devicePixelRatio);
    plain.setSize(window.innerWidth, window.innerHeight, false);
    plain.setClearColor(0xffffff);
    const black = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });
    const only3d = new THREE.Scene();
    only3d.overrideMaterial = black;
    for (const c of live) only3d.add(c.root);
    for (const l of labels) l.el.style.color = '#222';
    silhouette = () => plain.render(only3d, render.camera);
  }

  const v = new THREE.Vector3();
  runLoop(ctx, () => {
    if (!paused) step(ctx.time.realDt);
    render.render();
    silhouette?.();
    for (const l of labels) {
      v.copy(l.at).project(render.camera);
      l.el.style.left = `${((v.x + 1) / 2) * window.innerWidth}px`;
      l.el.style.top = `${((1 - v.y) / 2) * window.innerHeight}px`;
      l.el.style.display = params.has('far') ? 'none' : '';
      l.el.style.textShadow = params.has('sil') ? 'none' : '';
    }
  });
}
