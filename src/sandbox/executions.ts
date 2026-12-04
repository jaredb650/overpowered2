/**
 * Executions test page (docs/proposals/executions-build.md section 5): the real game (`createCtx` + `Game`) with real Outpost
 * soldiers, on the Test Range's flat lit floor under Endless Humans' rules. The player and one victim stand 2.0 m apart,
 * facing each other; `window.__exec.play()` starts the scene the URL names, exactly as a completed hold of F does.
 *
 *   /?sandbox=executions&exec=<pistol|knife|grenade|arm|floorPistol|floorKnife>&state=<stand|kneel|cower|panic|floor>
 *     &type=<trooper|gunner|rocketeer|sniper|warden>&cam=<fp|side>&wall=<0|1>&stair=<0|1>&fling=<1|0>&squad=<0|1>
 *
 *   state   stand: mortally wounded on his feet; kneel: surrendered; cower; panic; floor: floored
 *   cam     fp: the player's view; side: a fixed camera 2.4 m to the player's right of the midpoint, 1.3 m up, at the midpoint
 *   wall    a wall 0.6 m behind him and one 0.6 m behind the player        stair  him one 0.3 m step up
 *   squad   four troopers 12 m behind him (the grenade's friends)          fling  0: the kill's throw left out
 *
 * window.__exec: ready (true once he stands in his state), play(kind?, state?), metrics(), victim(), step(seconds) for scripts.
 * Frame times for `metrics()` come from the game's own per-frame CPU time (`game.stats().cpuMs`).
 */
import * as THREE from 'three';
import { ACTIVE, pickContract } from '../contracts/select';
import { Game, createCtx } from '../core/Game';
import type { EnemyId } from '../core/gameplay';
import type { EnemyManager } from '../enemies/EnemyManager';
import type { Waves } from '../enemies/waves';
import type { Outpost } from '../enemies/outpost';
import { pose, type Soldier } from '../enemies/outpost/soldier';
import type { ExecId } from '../enemies/outpost/executions/scene';
import type { PostureName } from '../characters/animation/postures';

/** Where the two stand: the player at z 6 facing -Z, him at z 4 facing the player. */
const PLAYER_AT = new THREE.Vector3(0, 0, 6);
const VICTIM_AT = new THREE.Vector3(0, 0, 4);
/** Frames after he is put in his state before he counts as standing in it. */
const SETTLE_FRAMES = 150;
/** Frames his brain stays off and the player is held in place, before both are let settle. */
const HOLD_FRAMES = 30;

type State = 'stand' | 'kneel' | 'cower' | 'panic' | 'floor';

export default async function executions(params: URLSearchParams): Promise<void> {
  // Endless Humans' rules (Outpost soldiers) on the Test Range's floor. The contract is read at load, so it is set first.
  Object.assign(ACTIVE, pickContract('outpost', 'range'));
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const ctx = await createCtx(canvas);
  const game = new Game(ctx);
  await game.init(() => {});
  game.run();
  game.newRun();
  const enemies = ctx.enemies as unknown as EnemyManager;
  const waves = ctx.waves as unknown as Waves;
  waves.reset();
  const o = enemies.outpost as Outpost;
  const x = o.executions;

  const kind = (params.get('exec') ?? 'pistol') as ExecId;
  let state = (params.get('state') ?? 'stand') as State;
  const type = (params.get('type') ?? 'trooper') as EnemyId;
  const side = params.get('cam') === 'side';
  const wall = params.get('wall') === '1';
  const stair = params.get('stair') === '1';
  const squad = params.get('squad') === '1';
  x.flingOn = params.get('fling') !== '0';

  const p = ctx.player;
  p.maxHealth = p.health = 1e6;
  p.teleport(PLAYER_AT, 0);
  p.yaw = 0;
  p.pitch = -0.12;

  const mat = new THREE.MeshStandardMaterial({ color: 0x6a7480, roughness: 0.85 });
  const box = (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number) => {
    ctx.physics.addStaticBox(new THREE.Vector3(cx, cy, cz), new THREE.Vector3(hx, hy, hz), null, 'concrete');
    const m = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2), mat);
    m.position.set(cx, cy, cz);
    m.castShadow = m.receiveShadow = true;
    ctx.render.scene.add(m);
  };
  const victimAt = VICTIM_AT.clone();
  if (wall) {
    box(0, 1.5, VICTIM_AT.z - 0.6 - 0.1, 3, 1.5, 0.1);
    box(0, 1.5, PLAYER_AT.z + 0.6 + 0.1, 3, 1.5, 0.1);
  }
  if (stair) {
    // One step: its edge between the two, so he stands 0.3 m up and the player's spot is on the floor.
    box(0, 0.15, 2.8, 3, 0.15, 1.5);
    victimAt.y = 0.3;
  }

  // The victim, in a squad of his own; and the grenade's friends behind him.
  const own = o.muster(1, victimAt.clone());
  const e = o.enlistInto(own, type, victimAt.clone());
  if (!e) throw new Error('executions sandbox: no victim spawned');
  const s = o.soldierOf(e)!;
  const friends: Soldier[] = [];
  if (squad) {
    const q = o.muster(4, new THREE.Vector3(0, 0, VICTIM_AT.z - 12));
    for (let i = 0; i < 4; i++) {
      const f = o.enlistInto(q, 'trooper', new THREE.Vector3(-1.5 + i, 0, VICTIM_AT.z - 12));
      const fs = f ? o.soldierOf(f) : undefined;
      if (fs) friends.push(fs);
    }
  }

  /** Holds him where he was put, in his state, until `play`. */
  let holding = true;
  let awake = false;
  const hold = (): void => {
    if (!holding || !e.alive) return;
    // His brain off while he waits, so two runs of a picture are the same; `wake()` turns it on (the prompt's still: a man
    // in a script is no target). `play()` turns it on too, as the scene starts. His place is held either way.
    e.scriptedNpc = !awake;
    // Stands where he was put (the Test Range's dummy rule): his brain runs, his feet do not walk in place.
    e.dummy = true;
    e.mode = 'hold';
    e.position.copy(victimAt);
    e.velocity.set(0, 0, 0);
    e.yaw = 0;
    e.attack = null;
    // A prisoner or a cowering man is on his knees with his gun on the floor, as in the game once he has given up.
    if (state === 'kneel' || state === 'cower') {
      pose(e, POSTURE[state]);
      (e.char.anim as unknown as { disarm?(): void }).disarm?.();
    }
    // Friends hold still too, facing him, so every picture is the same.
    for (const f of friends) {
      f.e.scriptedNpc = true;
      f.e.mode = 'hold';
      f.e.velocity.set(0, 0, 0);
      f.e.attack = null;
    }
    if (!side && frames < HOLD_FRAMES) {
      p.teleport(PLAYER_AT, 0);
      p.yaw = 0;
      p.pitch = state === 'kneel' || state === 'cower' ? -0.32 : -0.12;
    }
  };

  const POSTURE: Record<State, PostureName> = { stand: 'stand', kneel: 'kneel', cower: 'cower', panic: 'stand', floor: 'downed' };
  const putInState = (st: State): void => {
    state = st;
    const b = s.injuries;
    s.surrendered = false;
    s.fate = 'none';
    s.corner = 'none';
    if (st === 'stand') {
      b.condition = 'mortal';
      b.mortalUntil = Infinity;
      b.nextStumble = Infinity;
    } else if (st === 'kneel') {
      own.leave(s);
      s.fate = 'surrender';
      o.onSurrender(s);
    } else if (st === 'cower') {
      own.leave(s);
      s.fate = 'flee';
      s.corner = 'cower';
    } else if (st === 'panic') {
      s.morale = 20;
      s.state = 'panicked';
    } else {
      b.floored = true;
    }
    pose(e, POSTURE[st]);
  };
  putInState(state);

  // Side camera: the victim and the room, the first-person arms not drawn.
  const midpoint = new THREE.Vector3().addVectors(PLAYER_AT, VICTIM_AT).multiplyScalar(0.5);
  const seatPos = new THREE.Vector3(midpoint.x + 2.4, 1.3, midpoint.z);
  if (side) {
    const look = new THREE.Vector3(midpoint.x, 1.0, midpoint.z).sub(seatPos);
    ctx.camera.setSeat({ position: seatPos, yaw: Math.atan2(-look.x, -look.z), pitch: Math.atan2(look.y, Math.hypot(look.x, look.z)), roll: 0, shake: 0 });
    ctx.render.viewScene.visible = false;
  }

  // Frame times: the game's own CPU time per frame, the second before the scene and during it.
  const times: { at: number; ms: number; scene: boolean }[] = [];
  let frames = 0;
  const api = {
    ready: false,
    ctx, game, o, x, s,
    victim: () => e,
    /** His brain on (and the player let stand), for a still of the prompt before any scene. */
    wake(): void {
      awake = true;
    },
    /** Starts the scene, exactly as a completed hold does. */
    play(k: ExecId = kind, st?: State): boolean {
      if (st && st !== state) putInState(st);
      holding = false;
      e.scriptedNpc = false;
      e.dummy = false;
      if (side) {
        // The spot check and the reach ask for the player's own view: a seat keeps the camera, not the player.
        p.yaw = 0;
      }
      return x.startOn(s, k);
    },
    metrics() {
      const m = x.readMetrics();
      const idle = times.filter(t => !t.scene).slice(-60);
      const inScene = times.filter(t => t.scene);
      const mean = (a: typeof times) => (a.length ? a.reduce((n, t) => n + t.ms, 0) / a.length : NaN);
      return {
        ...m,
        frameMs: +mean(inScene).toFixed(3),
        idleMs: +mean(idle).toFixed(3),
        worstMs: inScene.length ? Math.max(...inScene.map(t => t.ms)) : NaN,
        state, type, kind,
      };
    },
  };
  (window as unknown as { __exec: typeof api }).__exec = api;
  (window as unknown as { __op2: unknown }).__op2 = { ctx, game, stats: () => game.stats() };

  const tick = (): void => {
    frames++;
    hold();
    if (holding && frames > SETTLE_FRAMES && (side || p.state === 'ground')) api.ready = true;
    const ms = Number(game.stats().cpuMs);
    times.push({ at: ctx.time.elapsed, ms, scene: x.active });
    if (times.length > 600) times.shift();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
