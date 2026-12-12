/** /?sandbox=juggernaut&exec=deadWeight or &exec=backBreaker. Uses the live melee offer. */
import { Vector3 } from 'three';
import { ACTIVE, pickContract } from '../contracts/select';
import { Game, createCtx } from '../core/Game';
import type { EnemyManager } from '../enemies/EnemyManager';
import type { Waves } from '../enemies/waves';

export default async function juggernaut(params: URLSearchParams): Promise<void> {
  Object.assign(ACTIVE, pickContract('crucible', 'crucible'));
  const ctx = await createCtx(document.getElementById('game') as HTMLCanvasElement);
  const game = new Game(ctx);
  await game.init(() => {});
  game.run();
  game.newRun();
  (ctx.waves as Waves).reset();
  const manager = ctx.enemies as EnemyManager;
  const e = manager.spawn('juggernaut', new Vector3(0, 0, -87))!;
  e.entrance = 'none';
  e.yaw = 0;
  e.attacks = [];
  e.speedMul = 0;
  e.scriptedNpc = true;
  e.mode = 'hold';
  e.face = 'move';
  for (const region of ['legL', 'legR'] as const) {
    ctx.gore.sever(e.char, region, { amount: 200, point: e.position.clone(), dir: new Vector3(0, 0, -1), source: 'sandbox', force: 40, type: 'melee', region });
  }
  manager.model.updateMaim(e);
  const deadWeight = params.get('exec') === 'deadWeight';
  const p = ctx.player;
  const startAt = deadWeight ? new Vector3(1.9, 0, -86.35) : new Vector3(0, 0, -84.25);
  const place = () => {
    p.teleport(startAt, deadWeight ? Math.PI / 2 : 0);
    p.pitch = -0.43;
  };
  place();
  if (!params.has('hud')) document.getElementById('ui')!.style.visibility = 'hidden';
  const play = () => ctx.weapons.meleeHold?.begin();
  const api = { ctx, game, e, play, ready: false };
  Object.assign(window, { __jug: api, __op2: api });
  const start = ctx.time.playerElapsed;
  const settle = () => {
    const age = ctx.time.playerElapsed - start;
    e.yaw = 0;
    e.face = 'move';
    // Let the brain choose crawl itself. Hold its facing once chosen so both approaches can be tested.
    if (age < 1.4) return place();
    e.scriptedNpc = false;
    if (e.behaviour?.name !== 'crawl') return;
    e.thinkAt = Infinity;
    e.mode = 'hold';
    if (age < 1.6 || !ctx.weapons.meleeHold?.offer()) return;
    ctx.render.beforeDraw!.delete(settle);
    api.ready = true;
    if (!params.has('manual')) play();
  };
  ctx.render.beforeDraw!.add(settle);
}
