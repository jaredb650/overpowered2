/** /?sandbox=bulletcam  ·  Space plays again, hold Ctrl to stretch, Enter skips.
 * Try &weapon=ultramag&mod=ultramagHyper. Repeat mod for attachments.
 * Staged in the Test Range. The demo can delay its one shot until contact because
 * the soldier is held still. Live play uses a confirmed result (docs/proposals/bullet-cam.md). */
import * as THREE from 'three';
import { ACTIVE, pickContract } from '../contracts/select';
import { Game, createCtx } from '../core/Game';
import type { EnemyManager } from '../enemies/EnemyManager';
import type { Waves } from '../enemies/waves';
import { HumanoidBone } from '../characters/rig';
import { BulletCam, STRETCH } from '../player/bulletCam';
import { BulletImpact } from '../player/bulletImpact';
import { BulletSound } from '../player/bulletSound';
import { ImpactReveal } from '../characters/anatomy/impactReveal';
import { WEAPONS } from '../weapons/data';
import { moddedDef, MOD_ORDER, MODS } from '../weapons/mods';
import { models, shapeOf, ShotVisual } from '../player/shotVisual';

const V = THREE.Vector3;
const SCALE = 'bulletCamDemo';

export default async function bulletcam(params: URLSearchParams) {
  Object.assign(ACTIVE, pickContract('outpost', 'range'));
  const ctx = await createCtx(document.getElementById('game') as HTMLCanvasElement);
  const game = new Game(ctx);
  await game.init(() => {});
  game.newRun();
  (ctx.waves as Waves).reset();
  const { player, render, time, camera, physics } = ctx;
  const enemies = ctx.enemies as EnemyManager;
  const army = enemies.outpost!;
  const distance = THREE.MathUtils.clamp(Number(params.get('dist')) || 16, 6, 26);
  const start = new V(0, 0, 13);
  const end = new V(0, 0, 13 - distance);
  const visual = new ShotVisual(), sound = new BulletSound(ctx.audio), reveal = new ImpactReveal();
  const projectiles = new THREE.Group();
  render.scene.add(projectiles);
  let strike: BulletImpact | undefined, stop = Infinity;
  // Stage a single ray so different calibers can be compared on the same path.
  const base = Object.values(WEAPONS).find(w => w.id === params.get('weapon')
    && !w.round && !w.bellows && (w.mode === 'auto' || w.mode === 'semi' || w.mode === 'spin')) ?? WEAPONS.harrow;
  ctx.weapons.give(base.id);
  const mods = params.getAll('mod');
  for (const id of MOD_ORDER) {
    if (!mods.includes(id) || MODS[id].weapon !== base.id || MODS[id].patch.round) continue;
    ctx.weapons.grantMod?.(id);
    ctx.weapons.fitMod?.(id);
  }
  const weapon = moddedDef(base.id, ctx.weapons.fitted ?? new Set());
  const kind = shapeOf(weapon);
  const rings = render.scene.getObjectByName('fx.trailRings');
  const ringLayers = rings?.layers.mask;
  document.getElementById('ui')!.style.visibility = 'hidden';
  ctx.weapons.switchTo(weapon.id);
  player.teleport(start, 0);
  player.pitch = -0.3 / distance;
  const variant = params.get('take');
  const spawn = () => {
    const e = army.enlistInto(army.muster(1, end.clone()), 'trooper', end.clone())!;
    e.scriptedNpc = e.dummy = true;
    e.mode = 'hold';
    e.yaw = variant === 'front' ? 0 : -0.48;
    army.soldierOf(e)!.holdout = true;
    return e;
  };
  let target = spawn();
  ctx.events.on('enemy:hit', ({ enemy, result }) => {
    if (enemy === target) strike?.record(result);
  });
  const origin = new V(), dir = new V(), delta = new V();
  const seat = { position: new V(), yaw: 0, pitch: 0, roll: 0, shake: 0 };
  let shot: BulletCam | null = null;
  let elapsed = 0, wait = 0, stretch = false, hit = false;
  let requested = !params.has('manual');
  const clear = (from: THREE.Vector3, to: THREE.Vector3) =>
    !physics.sweepCapsule(from, 0.105, 0, delta.subVectors(to, from));

  function impact() {
    if (hit) return;
    hit = true;
    target.scriptedNpc = target.dummy = false;
    if (shot) reveal.capture(target.char.mesh.skeleton);
    const result = ctx.combat.fireRay(origin, dir, {
      team: 'player', source: weapon.id, damage: variant === 'plate' ? 8 : variant === 'front' ? 60 : 160,
      force: 20, armour: variant === 'plate' ? 'light' : undefined, armorPiercing: variant !== 'plate', pierce: variant === 'plate' ? 0 : 1,
    });
    if (shot && strike) {
      stop = strike.resolve(kind, dir, shot.distance, origin.distanceTo(result.end), physics);
      reveal.prepare(target.char.mesh.skeleton, strike.exitAge);
    }
  }

  function finish() {
    time.popScale(SCALE);
    render.post.bulletDrift = 0;
    camera.setSeat(null);
    render.viewScene.visible = true;
    target.char.impactReveal = undefined;
    projectiles.clear();
    sound.cancel();
    strike = undefined;
    stop = Infinity;
    if (rings && ringLayers !== undefined) rings.layers.mask = ringLayers;
    shot = null;
  }

  function play() {
    if (shot || requested) return;
    if (hit) {
      enemies.reset();
      ctx.gore.clear();
      target = spawn();
      wait = 0;
      hit = false;
    }
    requested = true;
  }

  function launch() {
    requested = false;
    origin.copy(player.eye);
    const bone = target.char.bones[HumanoidBone.chest]!;
    dir.setFromMatrixPosition(bone.matrixWorld).add(new V(0, 0.045, 0)).sub(origin).normalize();
    target.scriptedNpc = false;
    const contact = enemies.raycast(origin, dir, distance + 2, true);
    if (weapon.sounds.length) ctx.audio.play(weapon.sounds[0].id, { unaffectedByTime: true });
    ctx.viewmodel.fire();
    ctx.fx.muzzleFlash(ctx.viewmodel.muzzle(new V()), dir, weapon.muzzle);
    if (contact && contact.enemy === target && !params.has('baseline')) {
      shot = BulletCam.replay(origin, contact.point, dir, models[kind], clear, params.has('left') ? -1 : 1, target.center.y, [], variant !== 'plate');
      if (shot) strike = new BulletImpact(contact.point, contact.normal);
    }
    if (!shot) return impact();
    rings?.layers.disableAll();
    elapsed = -0.055;
    time.pushScale(SCALE, 0, 0, 0, true);
  }

  // Stage before Game's RAF so contact runs before this frame's physics, effects and draw.
  const tick = () => {
    requestAnimationFrame(tick);
    if (game.state !== 'playing') return;
    if (!shot) {
      wait += time.realDt;
      if (requested && wait >= 0.85) launch();
    }
    if (!shot) return;
    const rate = stretch ? STRETCH : 1;
    const before = elapsed;
    elapsed += time.realDt * rate;
    if (elapsed < 0) return;
    if (before < 0) {
      render.viewScene.visible = false;
      camera.setSeat(seat);
      sound.start();
    }
    const cam = shot.sample(elapsed);
    if (elapsed >= cam.contact) {
      impact();
      time.pushScale(SCALE, cam.reactionScale(elapsed) * rate, 0, 0, true);
    }
    if (elapsed >= cam.duration) return finish();
    seat.position.copy(cam.eye);
    delta.subVectors(cam.look, cam.eye);
    seat.yaw = Math.atan2(-delta.x, -delta.z);
    seat.pitch = Math.atan2(delta.y, Math.hypot(delta.x, delta.z));
    const age = elapsed - cam.contact;
    sound.advance(elapsed, cam.cut, cam.contact, strike);
    if (hit) {
      reveal.age = age;
      target.char.impactReveal = age < 0.65 ? reveal : undefined;
    }
    projectiles.clear();
    visual.beginFrame();
    if (age > 0 && strike!.outcome !== 'through') {
      visual.deform(kind, strike!, dir, age);
      projectiles.add(visual.spentRounds()!);
    } else if (cam.travel <= stop) projectiles.add(visual.place(kind, cam, [], elapsed, weapon.load));
  };
  render.beforeDraw!.add(() => {
    if (!shot || elapsed < 0) return;
    render.post.bulletDrift = shot.drift * (stretch ? STRETCH : 1);
    render.camera.fov = shot.fov;
    render.camera.updateProjectionMatrix();
  });
  window.addEventListener('keydown', e => {
    if (e.altKey || e.metaKey || e.code === 'Escape' || e.code.startsWith('F')) return;
    if (e.code === 'ControlLeft') stretch = true;
    if (e.code === 'Space' && !e.repeat) play();
    if (e.code === 'Enter' && shot && game.state === 'playing') { impact(); finish(); }
    if (['Space', 'Enter', 'ControlLeft'].includes(e.code)) e.preventDefault();
    // This page stages a fixed view. Do not let the player wander off or queue a live action.
    e.stopPropagation();
  }, true);
  window.addEventListener('keyup', e => { if (e.code === 'ControlLeft') stretch = false; }, true);
  window.addEventListener('blur', () => { stretch = false; });
  // Keep a click to unlock audio from firing a second, live round into the staged shot.
  window.addEventListener('mousedown', e => e.stopPropagation(), true);
  window.addEventListener('mousemove', e => e.stopPropagation(), true);
  window.addEventListener('wheel', e => e.stopPropagation(), true);
  Object.assign(window, {
    __op2: { ctx, game, stats: () => game.stats() },
    __bulletCam: { play, state: () => ({
      elapsed, hit, active: !!shot, outcome: strike?.outcome, material: strike?.material,
      headshot: strike?.headshot, severed: strike?.severed, alive: target.alive, scale: time.scale,
    }) },
  });
  requestAnimationFrame(tick);
  game.run();
}
