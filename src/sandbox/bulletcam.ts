/** /?sandbox=bulletcam  ·  Space plays again, hold Ctrl to stretch, Enter skips.
 * Staged in the Test Range. The demo can delay its one shot until contact because
 * the soldier is held still. Live play uses a confirmed result (docs/proposals/bullet-cam.md). */
import * as THREE from 'three';
import { ACTIVE, pickContract } from '../contracts/select';
import { Game, createCtx } from '../core/Game';
import type { EnemyManager } from '../enemies/EnemyManager';
import type { Waves } from '../enemies/waves';
import { HumanoidBone } from '../characters/rig';
import { BulletCam, ENTRY, REACTION_SCALE } from '../player/bulletCam';
import { makeRound } from '../player/bulletVisual';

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
  const round = makeRound();
  render.scene.add(round);
  round.visible = false;
  document.getElementById('ui')!.style.visibility = 'hidden';
  ctx.weapons.give('harrow');
  ctx.weapons.switchTo('harrow');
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
    ctx.combat.fireRay(origin, dir, {
      team: 'player', source: 'harrow', damage: variant === 'plate' || variant === 'front' ? 60 : 160,
      force: 20, armorPiercing: variant !== 'plate',
    });
  }

  function finish() {
    time.popScale(SCALE);
    render.post.setSpeed(0);
    camera.setSeat(null);
    render.viewScene.visible = true;
    round.visible = false;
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
    ctx.audio.play('harrow2_shot', { unaffectedByTime: true });
    ctx.viewmodel.fire();
    ctx.fx.muzzleFlash(ctx.viewmodel.muzzle(new V()), dir, 'carbine');
    if (contact && contact.enemy === target && !params.has('baseline')) {
      shot = BulletCam.plan(origin, contact.point, clear, params.has('left') ? -1 : 1);
    }
    if (!shot) return impact();
    elapsed = -0.055;
    time.pushScale(SCALE, 0, 0, 0, true);
    round.quaternion.setFromUnitVectors(new V(0, 0, 1), dir);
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
    const rate = stretch ? 0.48 : 1;
    const before = elapsed;
    elapsed += time.realDt * rate;
    if (elapsed < 0) return;
    if (before < 0) {
      render.viewScene.visible = false;
      camera.setSeat(seat);
      ctx.audio.play('bullet_whizz', { pitch: 0.65, unaffectedByTime: true });
    }
    const cam = shot.sample(elapsed);
    if (elapsed >= cam.contact) {
      time.pushScale(SCALE, REACTION_SCALE * rate, 0, 0, true);
      impact();
    }
    if (elapsed >= cam.duration) return finish();
    seat.position.copy(cam.eye);
    delta.subVectors(cam.look, cam.eye);
    seat.yaw = Math.atan2(-delta.x, -delta.z);
    seat.pitch = Math.atan2(delta.y, Math.hypot(delta.x, delta.z));
    round.position.copy(cam.bullet).addScaledVector(dir, -0.037);
    round.visible = elapsed < cam.contact + ENTRY;
  };
  render.beforeDraw!.add(() => {
    if (!shot || elapsed < 0) return;
    render.post.setSpeed(elapsed < shot.cut ? 0.88 : 0);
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
    __bulletCam: { play, state: () => ({ elapsed, hit, active: !!shot, alive: target.alive, scale: time.scale }) },
  });
  requestAnimationFrame(tick);
  game.run();
}
