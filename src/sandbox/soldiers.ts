/**
 * The human soldiers on a grey stage, going through every state they fight, suffer and hide in, for judging how they move.
 *
 *   /?sandbox=soldiers&who=trooper,brute&shot=advance,kneelFire&view=front,side,three
 *       one man per who x shot x view, side by side, each on his own treadmill. Views: front, side, right, three, rthree, back
 *       `who` is any soldier's model, or a trooper in a specialist's kit: flameTrooper, optic
 *   /?sandbox=soldiers&duo=slap:slapped,shake:shaken,haulUp:hauledUp&view=side
 *       two men a pair, face to face, `apart` metres between them (0.92), each gesture played from the top every 3 s
 *   &labels=0  no captions    &fov=26    &gap=1.7  metres between men
 *
 * `window.__soldiers`: step(dt), t (the shots' clock), men. Every shot runs on its own clock from the start (`SHOTS`).
 */
import * as THREE from 'three';
import { createRenderSystem, type Renderer } from '../render';
import { makeCtx, runLoop } from './harness';
import { createCharacterLibrary } from '../characters/index';
import type { Character } from '../characters/Character';
import type { HumanoidAnimator } from '../characters/animation/index';
import { postureShape, type PostureName } from '../characters/animation/postures';
import type { BakedLight, Ctx, LocomotionInput } from '../core/contracts';
import { HumanoidBone as B } from '../characters/rig';
import { Sidearms } from '../enemies/wounds/sidearm';
import type { Enemy } from '../enemies/Enemy';
import { dressFlameTrooperChar } from '../enemies/outpost/overtime/troops/flameTrooper';
import { dressOptic } from '../enemies/outpost/overtime/troops/optic';

interface Man {
  c: Character;
  anim: HumanoidAnimator;
  id: string;
  shot: Shot;
  loco: LocomotionInput;
  fired: number;
  held: number;
  beat: number;
  /** Both hands on the gun for a burst. */
  busy: boolean;
  once: Set<string>;
}

/** What a man is doing at `t` seconds. `aim` is gun on you; `v` is his speed, `x`/`z` the way he goes (z ahead of him). */
interface Doing { pose: PostureName; aim?: boolean; v?: number; x?: number; z?: number; fire?: boolean; pitch?: number; brace?: number; near?: number }
interface Shot { at(t: number, m: Man): Doing; wall?: 'low' | 'left' | 'right' }

/** The first of these names this build's posture table has: the same page then shows an older build too. */
const has = (...names: string[]): PostureName => names.find(n => postureShape(n as PostureName)) as PostureName;
const once = (m: Man, key: string, run: () => void): void => {
  if (m.once.has(key)) return;
  m.once.add(key);
  run();
};
const disarm = (m: Man) => once(m, 'disarm', () => {
  m.anim.disarm();
  for (const p of m.c.props) if (p.bone === B.handL || p.bone === B.handR) p.object.visible = false;
});
const drop = (m: Man, pistol: 1 | -1 | 0) => once(m, 'drop', () => {
  disarm(m);
  if (pistol) {
    if (pistol < 0) m.anim.rearm?.();
    sidearms.draw({ id: model(m.id), char: m.c, alive: true } as unknown as Enemy, pistol < 0);
  }
});
const at = new THREE.Vector3();
const push = new THREE.Vector3();
/** A hand on a wound, asked again as the wounds do (enemies/wounds `holdWorst`). `y`, `z` are on the bone, in metres. */
const hold = (m: Man, bone: number, x: number, y: number, z: number, t: number) => {
  if (t < m.held && !m.busy) return;
  m.held = t + 0.35;
  m.anim.holdWound(bone, m.c.bones[bone]!.localToWorld(at.set(x, y, z)), m.busy ? 0 : 0.8);
};
/** The old limp: a nudge as the bad leg takes his weight. */
const limpNudge = (m: Man, side: 1 | -1, t: number, v: number) => {
  const beat = Math.sin(t * v * 3.4) > 0 ? 1 : 0;
  if (beat === m.beat) return;
  m.beat = beat;
  if (!beat || v < 0.5) return;
  push.set(0, 0, 1).applyQuaternion(m.c.root.quaternion);
  m.anim.stumble(push, 0.08, side > 0 ? B.thighL : B.thighR);
};
const bursts = (t: number, from: number, on = 0.5, every = 1.3) => t > from && (t - from) % every < on;

const ready = has('ready', 'stand');
const kneelFire = has('kneelFire', 'crouch');
const fighter = (legs: (t: number) => Partial<Doing>): Shot => ({ at: t => ({ pose: ready, aim: true, fire: bursts(t, 0.6), ...legs(t) }) });

let sidearms: Sidearms;

/** A wounded man walks at you firing, stops, and fires from where he stopped. */
const wounded = (posture: PostureName, stopped: PostureName, v: number, hurt: (m: Man, t: number, v: number) => void): Shot => ({
  at: (t, m) => {
    const moving = t < 2.6;
    const speed = moving ? v : 0;
    const fire = moving ? bursts(t, 1, 0.3, 1.4) : bursts(t, 3.4, 0.45, 1.8);
    // The hand leaves the wound with the wind-up and goes back once the burst is out (enemies/wounds `holdWorst`).
    m.busy = fire || (moving ? bursts(t, 0.7, 0.3, 1.4) : bursts(t, 3, 0.4, 1.8));
    hurt(m, t, speed);
    return { pose: moving ? posture : stopped, aim: true, v: speed, z: 1, fire };
  },
});

const SHOTS: Record<string, Shot> = {
  relaxed: { at: () => ({ pose: 'stand' }) },
  patrol: { at: () => ({ pose: 'stand', v: 1.8, z: 1 }) },
  low: { at: () => ({ pose: ready }) },
  aim: { at: t => ({ pose: ready, aim: true, fire: bursts(t, 1.2) }) },
  advance: fighter(() => ({ v: 2.6, z: 1 })),
  sidestep: fighter(() => ({ v: 1.9, x: 1 })),
  sidestepR: fighter(() => ({ v: 1.9, x: -1 })),
  diagonal: fighter(() => ({ v: 2.3, x: 0.7, z: 0.7 })),
  fallback: fighter(() => ({ v: 2.2, z: -1 })),
  sprint: { at: () => ({ pose: 'stand', v: 5, z: 1 }) },
  runKneel: { at: t => {
    if (t < 1.2) return { pose: 'stand', v: 4.6, z: 1 };
    if (t < 1.8) return { pose: ready, aim: true, v: 4.6 * (1 - (t - 1.2) / 0.6), z: 1 };
    return { pose: kneelFire, aim: true, fire: bursts(t, 2.4) };
  } },
  kneelFire: { at: t => ({ pose: kneelFire, aim: true, fire: bursts(t, 0.8) }) },
  cover: { at: () => ({ pose: 'cover' }), wall: 'low' },
  peek: { at: t => {
    const u = t % 3.6;
    const up = u > 0.7 && u < 2.8;
    return { pose: up ? 'peek' : 'cover', aim: up, fire: up && bursts(u, 1.2, 0.4, 0.7) };
  }, wall: 'low' },
  leanLeft: { at: t => ({ pose: t % 3.6 > 0.6 ? 'leanLeft' : 'cover', aim: t % 3.6 > 0.6, fire: bursts(t % 3.6, 1.2) }), wall: 'right' },
  leanRight: { at: t => ({ pose: t % 3.6 > 0.6 ? 'leanRight' : 'cover', aim: t % 3.6 > 0.6, fire: bursts(t % 3.6, 1.2) }), wall: 'left' },
  blindLeft: { at: t => ({ pose: t % 3.2 > 0.6 ? has('blindLeft', 'cower') : 'cover', aim: t % 3.2 > 0.6, fire: bursts(t % 3.2, 1.1, 1.4, 9) }), wall: 'right' },
  blindRight: { at: t => ({ pose: t % 3.2 > 0.6 ? has('blindRight', 'cower') : 'cover', aim: t % 3.2 > 0.6, fire: bursts(t % 3.2, 1.1, 1.4, 9) }), wall: 'left' },
  blindOver: { at: t => ({ pose: t % 3.2 > 0.6 ? has('blindOver', 'cower') : 'cover', aim: t % 3.2 > 0.6, fire: bursts(t % 3.2, 1.1, 1.4, 9) }), wall: 'low' },

  flee: { at: (t, m) => { disarm(m); return { pose: 'flee', v: 5, z: 1 }; } },
  fleeDuck: { at: (t, m) => { disarm(m); return { pose: t % 2 > 0.9 ? has('fleeDuck', 'flee') : 'flee', v: 5, z: 1 }; } },
  panicRun: { at: () => ({ pose: has('panicRun', 'ready', 'stand'), v: 5, z: 1 }) },
  panicRunHurt: { at: (t, m) => { limpNudge(m, 1, t, 3.4); hold(m, B.spine, 0.04, 0.03, 0.14, t); return { pose: has('panicRunLeft', 'hunched', 'stand'), v: 3.4, z: 1 }; } },
  breather: { at: (t, m) => { disarm(m); return { pose: has('breather', 'crouch') }; } },
  cower: { at: (t, m) => { disarm(m); return { pose: 'cower', brace: t % 4.3 > 2.6 && t % 4.3 < 2.8 ? 1 : 0 }; } },
  cowerPlead: { at: (t, m) => { disarm(m); return { pose: has('cowerPlead', 'cower'), brace: t > 4.2 && t < 4.4 ? 1 : 0, near: t > 3.4 ? 0.8 : 0 }; } },
  cowerHuddle: { at: (t, m) => { disarm(m); return { pose: has('cowerHuddle', 'cower'), brace: t > 4.2 && t < 4.4 ? 1 : 0 }; } },
  cowerArmed: { at: () => ({ pose: 'cower' }) },
  breaks: { at: t => (t < 0.9 ? { pose: ready, aim: true, fire: t < 0.7 } : t < 2.9 ? { pose: 'cower' } : { pose: ready, aim: t > 3.5, fire: bursts(t, 3.8) }) },

  limpLeft: wounded(has('limpLeft', 'stand'), has('limpKneelLeft', 'crouch'), 1.7, (m, t, v) => limpNudge(m, 1, t, v)),
  limpRight: wounded(has('limpRight', 'stand'), has('limpRight', 'crouch'), 1.7, (m, t, v) => limpNudge(m, -1, t, v)),
  gut: wounded('hunched', 'hunched', 1.5, (m, t) => hold(m, B.spine, 0.04, 0.03, 0.14, t)),
  lung: wounded(has('lung', 'stand'), has('lung', 'stand'), 1.6, (m, t) => hold(m, B.chest, 0.09, 0.08, 0.14, t)),
  armLeft: wounded(has('armLeft', 'stand'), has('armLeft', 'stand'), 1.9, m => { once(m, 'arm', () => m.c.fracture(B.upperArmL, 'limp')); drop(m, -1); }),
  armRight: wounded(has('armRight', 'pistol'), has('armRight', 'pistol'), 1.9, m => { once(m, 'arm', () => m.c.fracture(B.upperArmR, 'limp')); drop(m, 1); }),
  concussed: { at: (t, m) => {
    once(m, 'daze', () => m.anim.daze(5));
    if (t % 1.4 < m.held) m.anim.stumble(push.set(Math.sin(t * 7), 0, Math.cos(t * 7)), 0.3, B.spine);
    m.held = t % 1.4;
    return { pose: has('dazed', 'crouch'), v: t < 2.4 ? 1.1 : 0, z: 1 };
  } },
  floorFire: { at: (t, m) => { drop(m, -1); hold(m, B.spine, 0.04, 0.03, 0.14, t); return { pose: has('floorFire', 'downed'), aim: true, fire: bursts(t, 0.8, 0.1, 0.7) }; } },
  floorCrawl: { at: (t, m) => { disarm(m); const go = t % 2.6 < 1.9; return { pose: has('floorCrawlLeft', 'downed'), v: go ? 0.5 : 0, z: 1 }; } },
  floorDying: { at: (t, m) => { disarm(m); hold(m, B.spine, 0.04, 0.03, 0.14, t); return { pose: has('floorDying', 'downed') }; } },
  selfAid: { at: (t, m) => { hold(m, B.thighL, 0.02, -0.18, 0.08, t); return { pose: has('tend', 'kneel') }; } },
  woundedFlee: { at: (t, m) => { disarm(m); limpNudge(m, 1, t, 2.6); hold(m, B.spine, 0.04, 0.03, 0.14, t); return { pose: has('fleeHurtLeft', 'flee'), v: 2.6, z: 1 }; } },

  // Behind a tall wall, and what men do to each other (postures.ts `WallPosture`, `MatePosture`).
  wallLeft: { at: t => ({ pose: t % 3.6 > 0.8 ? 'wallLeanLeft' : 'wallLeft', aim: t % 3.6 > 0.8, fire: bursts(t % 3.6, 1.4) }), wall: 'right' },
  wallRight: { at: t => ({ pose: t % 3.6 > 0.8 ? 'wallLeanRight' : 'wallRight', aim: t % 3.6 > 0.8, fire: bursts(t % 3.6, 1.4) }), wall: 'left' },
  wallLowLeft: { at: t => ({ pose: t % 3.6 > 0.8 ? 'wallLowLeft' : 'wallLeft', aim: t % 3.6 > 0.8, fire: bursts(t % 3.6, 1.4) }), wall: 'right' },
  wallLowRight: { at: t => ({ pose: t % 3.6 > 0.8 ? 'wallLowRight' : 'wallRight', aim: t % 3.6 > 0.8, fire: bursts(t % 3.6, 1.4) }), wall: 'left' },
  wallBlindLeft: { at: t => ({ pose: t % 3.2 > 0.6 ? 'wallBlindLeft' : 'wallLeft', aim: t % 3.2 > 0.6, fire: bursts(t % 3.2, 1.1, 1.4, 9) }), wall: 'right' },
  wallBlindRight: { at: t => ({ pose: t % 3.2 > 0.6 ? 'wallBlindRight' : 'wallRight', aim: t % 3.2 > 0.6, fire: bursts(t % 3.2, 1.1, 1.4, 9) }), wall: 'left' },
  haul: { at: () => ({ pose: 'haul', v: 1.4, z: -1 }) },
  hauled: { at: () => ({ pose: 'hauled', v: 1.4, z: 1 }) },
  charge: { at: t => ({ pose: 'charge', aim: true, v: 5, z: 1, fire: bursts(t, 0.4, 0.5, 0.9) }) },
  propped: { at: t => ({ pose: 'propped', aim: t > 1, fire: bursts(t, 1.6, 0.3, 1.1) }), wall: 'low' },
  ...Object.fromEntries((['slap', 'slapped', 'shake', 'shaken', 'haulUp', 'hauledUp', 'steadyHand', 'nod', 'beckon', 'shove', 'shoved', 'refuse', 'handGo', 'handStop',
    'radio', 'flipTable', 'pickUp', 'kneelBy', 'stackUp', 'barge', 'tapOut', 'capUp'] as const).map((pose): [string, Shot] => [pose, { at: () => ({ pose }) }])),

  handsUp: { at: (t, m) => { disarm(m); return { pose: 'handsUp' }; } },
  kneel: { at: (t, m) => { disarm(m); return { pose: 'kneel' }; } },
};

/** The specialists that are a trooper's body in other kit. */
const DRESSED: Record<string, (c: Character, ctx: Ctx) => void> = {
  flameTrooper: (c, ctx) => { dressFlameTrooperChar(c, ctx); },
  optic: (c, ctx) => { dressOptic({ char: c, uid: 0 } as unknown as Enemy, ctx); },
};
const model = (id: string): string => (DRESSED[id] ? 'trooper' : id);

const TURN: Record<string, number> = { front: 0, side: Math.PI / 2, right: -Math.PI / 2, three: 0.7, rthree: -0.7, back: Math.PI };
const GAP: Record<string, number> = { brute: 0.045, trooper: 0.09, gunner: 0.6, sniper: 1.2, rocketeer: 1.4, riot: 0.3 };

export default async function soldiers(params: URLSearchParams): Promise<void> {
  const render = (await createRenderSystem(document.getElementById('game') as HTMLCanvasElement)) as Renderer;
  const ctx = makeCtx({ render });
  render.init(ctx);
  const lib = createCharacterLibrary(ctx);
  ctx.characters = lib;
  sidearms = new Sidearms(ctx);
  const list = (key: string, or: string) => (params.get(key) ?? or).split(',').filter(Boolean);
  const ids = list('who', 'trooper');
  await lib.load([...new Set(ids.map(model))]);
  sidearms.init();
  await (lib as unknown as { prop(id: string): Promise<unknown> }).prop('pistol');

  const slab = (parent: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, d: number, m: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    parent.add(mesh);
  };
  slab(render.scene, 0, -0.5, 0, 120, 1, 80, render.materials.world('concreteDark'));
  slab(render.scene, 0, 12, -9, 160, 24, 0.4, new THREE.MeshBasicMaterial({ color: 0x98a0aa, fog: false }));
  const light = (x: number, y: number, z: number, color: number, intensity: number): BakedLight => ({ position: new THREE.Vector3(x, y, z), color, intensity, radius: 24 });
  await render.bakeLightVolume({
    bounds: new THREE.Box3(new THREE.Vector3(-30, -1, -10), new THREE.Vector3(30, 14, 22)),
    lights: [light(-4, 3.4, 5, 0xf0f4ff, 150), light(6, 2.8, 4, 0xc4d4ff, 110), light(0, 1.4, 7, 0xd8e4ff, 90), light(-7, 4, -4, 0x9fc4ff, 130), light(8, 4, -3, 0x9fc4ff, 110),
      light(-13, 5, 6, 0xe0eaff, 80), light(13, 5, 6, 0xe0eaff, 80)],
    isSolid: (_x, y, z) => y < 0 || z < -8.8,
    voxelSize: 1.5,
  });
  render.passes.fog = false;

  const gap = Number(params.get('gap') ?? 1.7);
  const men: Man[] = [];
  const labels: { at: THREE.Vector3; el: HTMLDivElement }[] = [];
  const duo = list('duo', '').map(d => d.split(':'));
  const apart = Number(params.get('apart') ?? 0.92);
  const cast: { id: string; shot: string; view: string; duo?: 0 | 1 }[] = duo.length
    ? duo.flatMap(([a, b]) => list('view', 'side').flatMap(view => [{ id: ids[0]!, shot: a!, view, duo: 0 as const }, { id: ids[1] ?? ids[0]!, shot: b!, view, duo: 1 as const }]))
    : ids.flatMap(id => list('shot', 'advance').flatMap(shot => list('view', 'front,side,three').map(view => ({ id, shot, view }))));
  const wall = new THREE.MeshBasicMaterial({ color: 0x59626e, transparent: true, opacity: 0.45, depthWrite: false });
  cast.forEach(({ id, shot, view, duo: side }, i) => {
    const c = lib.spawn(model(id)) as unknown as Character;
    DRESSED[id]?.(c, ctx);
    c.root.position.set((i - (cast.length - 1) / 2) * gap, 0, 0);
    c.root.rotation.y = TURN[view] ?? 0;
    if (side !== undefined) {
      // The pair stands about the middle of its two places, turned together, and looks at each other.
      const turn = TURN[view] ?? 0, mid = ((i - side) + 0.5 - (cast.length - 1) / 2) * gap;
      c.root.position.set(mid - Math.sin(turn) * (apart / 2) * (side ? -1 : 1), 0, -Math.cos(turn) * (apart / 2) * (side ? -1 : 1));
      c.root.rotation.y = turn + (side ? Math.PI : 0);
    }
    render.scene.add(c.root);
    const anim = c.anim as unknown as HumanoidAnimator;
    anim.treadmill = true;
    const s = SHOTS[shot]!;
    if (s.wall) {
      const g = new THREE.Group();
      g.position.copy(c.root.position);
      g.rotation.y = c.root.rotation.y;
      if (s.wall === 'low') slab(g, 0, 0.55, 0.62, 1.2, 1.1, 0.16, wall);
      else slab(g, s.wall === 'left' ? 0.62 : -0.62, 1.1, 0.62, 0.9, 2.2, 0.16, wall);
      render.scene.add(g);
    }
    men.push({ c, anim, id, shot: s, fired: 0, held: 0, beat: 0, busy: false, once: new Set(), loco: { speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true } });
    if (params.get('labels') !== '0') {
      const el = document.createElement('div');
      el.textContent = `${id} ${shot}`;
      el.style.cssText = 'position:fixed;transform:translate(-50%,0);color:#e8eaee;font:12px/1.2 system-ui,sans-serif;text-shadow:0 1px 2px #000;pointer-events:none;z-index:10;';
      document.body.appendChild(el);
      labels.push({ at: new THREE.Vector3(c.root.position.x, -0.1, 0.4), el });
    }
  });

  const cam = render.camera;
  cam.fov = Number(params.get('fov') ?? 24);
  const tall = Math.max(...men.map(m => m.c.rig.height)) * 1.12;
  const tan = Math.tan((cam.fov * Math.PI) / 360);
  const away = Math.max((cast.length * gap) / 2 / (tan * cam.aspect), tall / 2 / tan) + 0.4;
  cam.updateProjectionMatrix();
  cam.position.set(0, tall * 0.62, away);
  cam.lookAt(0, tall * 0.43, 0);

  const flashGeo = new THREE.SphereGeometry(0.07, 6, 4);
  const flashMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.2, 0.7), toneMapped: false, fog: false });
  const flashes = men.map(() => {
    const f = new THREE.Mesh(flashGeo, flashMat);
    render.scene.add(f);
    return f;
  });

  const hook = { t: 0, men, step: (dt: number) => {
    hook.t += dt;
    const t = hook.t;
    men.forEach((m, i) => {
      const d = m.shot.at(t, m);
      const l = m.loco as LocomotionInput & { aiming?: boolean };
      // Pairs play their gesture over and over: something else for a moment, then from the top.
      m.anim.setPosture(duo.length && t % 3 > 2.8 ? 'guard' : d.pose);
      const len = Math.hypot(d.x ?? 0, d.z ?? 0) || 1;
      l.speed = d.v ?? 0;
      l.moveX = l.speed ? (d.x ?? 0) / len : 0;
      l.moveZ = l.speed ? (d.z ?? 0) / len : 0;
      l.aiming = d.aim ?? false;
      l.attention = { yaw: 0, pitch: 0, tilt: 0, brace: d.brace ?? 0, near: d.near ?? 0 };
      flashes[i]!.visible = false;
      if (d.fire && t >= m.fired) {
        m.fired = t + (GAP[m.id] ?? 0.1);
        m.anim.play('shoot', m.id === 'brute' ? 1.8 : 1.2);
        if (m.c.muzzle) {
          m.c.muzzle.getWorldPosition(flashes[i]!.position);
          flashes[i]!.visible = true;
        }
      }
      m.anim.setLocomotion(l);
      m.anim.update(dt, 0);
    });
  } };
  (window as unknown as Record<string, unknown>).__soldiers = hook;

  const v = new THREE.Vector3();
  runLoop(ctx, () => {
    hook.step(ctx.time.realDt);
    render.render();
    for (const l of labels) {
      v.copy(l.at).project(cam);
      l.el.style.left = `${((v.x + 1) / 2) * window.innerWidth}px`;
      l.el.style.top = `${((1 - v.y) / 2) * window.innerHeight}px`;
    }
  });
}
