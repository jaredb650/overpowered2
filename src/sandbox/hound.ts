/**
 * /?sandbox=hound&exec=houndJawRip | houndSlam | houndStomp | houndWrench [&view=side] [&hud] [&manual] [&seed=1]: the Graft-Hound's
 * executions on a live dog (enemies/hound). `__hound.play(kind, view)` sets another one up on the same page.
 */
import { Vector3 } from 'three';
import { ACTIVE, pickContract } from '../contracts/select';
import { Game, createCtx } from '../core/Game';
import { DevFlags } from '../core/devflags';
import type { EnemyManager } from '../enemies/EnemyManager';
import type { Enemy } from '../enemies/Enemy';
import type { HoundExecution } from '../enemies/hound/rules';
import type { Waves } from '../enemies/waves';

export default async function hound(params: URLSearchParams): Promise<void> {
  Object.assign(ACTIVE, pickContract('crucible', 'crucible'));
  const ctx = await createCtx(document.getElementById('game') as HTMLCanvasElement);
  const game = new Game(ctx);
  await game.init(() => {});
  game.run();
  game.newRun();
  (ctx.waves as Waves).reset();
  const manager = ctx.enemies as EnemyManager;
  // No power-ups dropping into the picture.
  DevFlags.progression = false;
  const p = ctx.player;
  if (!params.has('hud')) document.getElementById('ui')!.style.visibility = 'hidden';
  const manual = params.has('manual');
  let e: Enemy | null = null, side = false, down = false, beside = false, near = false, age = 0;
  const look = new Vector3(), from = new Vector3(0, 1.5, -80);
  const log: { event: string; kind: string; t: number }[] = [];
  for (const event of ['execution:start', 'execution:kill', 'execution:end'] as const) {
    ctx.events.on(event, x => { log.push({ event, kind: x.kind, t: ctx.time.playerElapsed }); });
  }
  const play = (kind: HoundExecution, view = 'first', distance = 6.2): void => {
    manager.reset();
    ctx.gore.reset?.();
    ctx.viewmodel?.cleanBlood?.();
    ctx.render.decals.clear();
    manager.houndExecutions.force = kind;
    manager.houndExecutions.seed = params.has('seed') ? Number(params.get('seed')) : null;
    side = view === 'side';
    down = kind === 'houndStomp' || kind === 'houndWrench';
    age = 0;
    beside = near = false;
    p.teleport(new Vector3(0, 0, -81), 0);
    p.pitch = down ? -0.7 : -0.1;
    e = manager.spawn('hound', new Vector3(0, 0, -81 - (down ? 1.9 : distance))) as Enemy;
    e.entrance = 'none';
    e.yaw = 0;
  };
  ctx.render.beforeDraw!.add(() => {
    const scene = manager.houndExecutions.scene;
    if (e && !scene && e.alive) {
      age++;
      if (down) {
        if (age === 2) manager.knockdown(e, new Vector3(0.6, 0, -0.4), 2.2);
        if (!near && ctx.gore.downed(e.char)?.landed) {
          near = true;
          const n = e.char.bones[3]!.getWorldPosition(new Vector3());
          p.teleport(new Vector3(n.x + 0.5, 0, n.z + 1.3), 0);
        }
        if (age > 12) {
          // Look at it, wherever it rolled.
          const n = e.char.bones[3]!.getWorldPosition(new Vector3());
          p.yaw = Math.atan2(-(n.x - p.eye.x), -(n.z - p.eye.z));
          p.pitch = Math.atan2(n.y - p.eye.y, Math.hypot(n.x - p.eye.x, n.z - p.eye.z));
        }
      }
      if (!manual && (!down || (near && e.downed)) && ctx.weapons.meleeHold!.offer()) ctx.weapons.meleeHold!.begin();
    }
    const view = ctx.render.viewScene;
    view.visible = !side;
    if (!side) return;
    const { camera } = ctx.render;
    if (down) {
      // Square to the player's line on wherever it landed.
      if (scene && !beside) {
        beside = true;
        e!.char.bones[2]!.getWorldPosition(look).y = 0.35;
        from.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw)).multiplyScalar(2.3).add(look).y = 1.5;
      }
      camera.position.copy(from);
      camera.lookAt(look);
    } else {
      camera.position.set(3.9, 1.5, -81.9);
      camera.lookAt(0, 1.35, -82);
    }
    camera.fov = 52;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  });
  const api = { ctx, game, manager, play, log, get e() { return e; }, get scene() { return manager.houndExecutions.scene; } };
  Object.assign(window, { __hound: api, __op2: api });
  play((params.get('exec') ?? 'houndJawRip') as HoundExecution, params.get('view') ?? 'first');
}
