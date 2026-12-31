/**
 * Executions test page (docs/proposals/executions-build.md section 5): the real game (`createCtx` + `Game`) with real Outpost
 * soldiers, on the Test Range's flat lit floor under Endless Humans' rules. The player and one victim stand 2.0 m apart,
 * facing each other; `window.__exec.play()` starts the scene the URL names, exactly as a completed hold of F does.
 *
 *   /?sandbox=executions&exec=<pistol|knife|grenade|headRip|floorPistol|floorKnife|stomp|katanaStab|katanaReversal|katanaDraw|katanaBehead|
 *     katanaSkewer|katanaCuts|katanaRise|katanaDisarm|katanaSpin|katanaFace|katanaBash|katanaBisect|katanaYSplit|boneSpear|spearHand|faceDent|headChop|whipSnap|airTakedown|backhand|fingerGun|handshake|pullStart|
 *     takedownStab|takedownBack|takedownSlit|takedownBrute|foursFace|foursStock|foursPistol|katanaFours|claymoreFours|furrowFours>
 *     &state=<stand|kneel|cower|panic|floor|downed|fours|back|air>&approach=<front|left|right|rear>
 *     &type=<trooper|gunner|rocketeer|sniper|warden>&cam=<fp|side>&helmet=<0|1>&wall=<0|1>&stair=<0|1>&fling=<1|0>&squad=<0|1>
 *     &weapon=<id>&energy=<0|1>&armed=<0|1>&behind=<0|1>&facing=<radians>
 *
 *   state   stand: mortally wounded on his feet; kneel: surrendered; cower; panic; floor: floored; downed: ragdoll; fours: braced get-up
 *   pose    the posture he waits in, over his state's own (`state=panic&pose=cower`, `state=floor&pose=floorFire`, `state=flee&pose=panicRunLeft`)
 *   air     triggers the real Crouch dive. `facing` sets the soldier's yaw in radians and overrides `behind`.
 *   cam     fp: the player's view; side: a fixed camera 2.4 m to the player's right of the midpoint, 1.3 m up, at the midpoint
 *   wall    a wall 0.6 m behind him and one 0.6 m behind the player        stair  him one 0.3 m step up
 *   squad   four troopers 12 m behind him (the grenade's friends)          fling  0: the kill's throw left out
 *   hud     1: the HUD shown (hidden by default, so two runs of a fixed view are the same: its text fades in real time)
 *   vm      0: the player's gun and viewmodel hidden
 *   warm    0: no man killed in the background before the scene (by default one is, so first-kill shaders are compiled)
 *   phys    1: his brain on from the start, so he stands on his physics body (gore's led body) when the scene takes him
 *   weapon  the weapon in the player's hand (`sword`: the katana, whose own scenes are then the only ones drawn)
 *   energy  1: the katana's energy blade (`swordEnergy`) fitted          armed  1: a standing man keeps his gun (the
 *           katana's disarm needs one); with the katana in hand and no `armed=1`, a standing or panicked man drops it first
 *   (the side camera stands 3.4 m out for a katana scene, not 2.4: a man 1.4 m away and a 2.9 m dash fit in it)
 *   (a panicked man is only offered at arm's length: the player stands 1.5 m from him, not 2.0)
 *   behind  1: he faces away from the player (with `state=floor`: crawling away, the whip snap's way in)
 *
 *   type may also be a swarm creature (husk, spitter, butcher, bloater, lurker...): the Crucible's rules, no Outpost, every
 *           scene open to it whatever its allowlist says. States stand, floor (both legs off, crawling), downed, fours, back;
 *           `fit=0` leaves out its own stand distance and camera height (creatures.ts)
 *
 *   state=hooked (a `gaff*` scene's default): the real hook from the real Gaff at a well man `dist` metres off; `bare=1` his plates
 *           off and his health down, `behind=1` his back to the player
 *
 * window.__exec: ready (true once he stands in his state), play(kind?, state?), hideView(hide?), orbit(target, yaw, pitch, dist),
 * metrics(), victim(), again(kind, state, weapon?) (a fresh creature on a clean floor, for the next scene) for scripts.
 * Frame times for `metrics()` come from the game's own per-frame CPU time (`game.stats().cpuMs`).
 */
import * as THREE from 'three';
import { ACTIVE, pickContract } from '../contracts/select';
import { Game, createCtx } from '../core/Game';
import type { EnemyId, WeaponId } from '../core/gameplay';
import type { EnemyManager } from '../enemies/EnemyManager';
import type { Waves } from '../enemies/waves';
import type { Outpost } from '../enemies/outpost';
import { pose, type Soldier } from '../enemies/outpost/soldier';
import type { ExecId } from '../enemies/outpost/executions/scene';
import { SCENES } from '../enemies/outpost/executions/registry';
import { CREATURE_FIT, standIn } from '../enemies/outpost/executions/creatures';
import { ENEMIES } from '../enemies/data';
import { bodyTypeOf } from '../enemies/outpost/elite/plan';
import { HumanoidBone as HB } from '../characters/rig';
import type { PostureName } from '../characters/animation/postures';

/** Where the two stand: the player at z 6 facing -Z, him at z 4 facing the player. */
const PLAYER_AT = new THREE.Vector3(0, 0, 6);
const VICTIM_AT = new THREE.Vector3(0, 0, 4);
/** Frames after he is put in his state before he counts as standing in it. */
const SETTLE_FRAMES = 150;
/** Frames his brain stays off and the player is held in place, before both are let settle. */
const HOLD_FRAMES = 30;

type State = 'hooked' | 'stand' | 'kneel' | 'cower' | 'panic' | 'floor' | 'downed' | 'fours' | 'back' | 'flee' | 'air';

const SOLDIERS: ReadonlySet<EnemyId> = new Set<EnemyId>(['trooper', 'gunner', 'brute', 'rocketeer', 'sniper', 'riot', 'warden']);

/** The few Outpost calls this page makes, answered for a creature: no squad, no gun, no surrender. */
function creatureYard(enemies: EnemyManager): Outpost {
  return {
    executions: enemies.executions,
    muster: () => ({ leave() {} }),
    enlistInto: (_: unknown, id: EnemyId, at: THREE.Vector3) => enemies.spawn(id, at),
    soldierOf: standIn,
    dropWeapon() {}, dropShield() {}, onSurrender() {},
    killOutright: enemies.executions.o.killOutright.bind(enemies.executions.o),
  } as unknown as Outpost;
}

export default async function executions(params: URLSearchParams): Promise<void> {
  const type = (params.get('type') ?? 'trooper') as EnemyId;
  const creature = !SOLDIERS.has(bodyTypeOf(type));
  // Endless Humans' rules (Outpost soldiers) on the Test Range's floor. The contract is read at load, so it is set first.
  Object.assign(ACTIVE, pickContract(creature ? 'crucible' : 'outpost', 'range'));
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const ctx = await createCtx(canvas);
  const game = new Game(ctx);
  await game.init(() => {});
  game.run();
  game.newRun();
  const enemies = ctx.enemies as unknown as EnemyManager;
  const waves = ctx.waves as unknown as Waves;
  waves.reset();
  if (creature) await ctx.characters.load?.([ENEMIES[type].archetype ?? type]);
  // An Elite's own body is loaded on request: without it he stands here as the man he is built on.
  else if (type.startsWith('elite_')) await ctx.characters.load?.([type]);
  const o = enemies.outpost ?? creatureYard(enemies);
  const x = o.executions;
  if (creature) x.o.scenesFor = (_, all) => all;
  if (params.get('fit') === '0') delete (CREATURE_FIT as Partial<Record<EnemyId, unknown>>)[type];
  // Every scene file, the katana's too, whatever KATANA_EXECUTIONS says: this page is where they are built and checked.
  x.scenes = SCENES;

  let kind = (params.get('exec') ?? 'pistol') as ExecId;
  let state = (params.get('state') ?? (kind.startsWith('gaff') ? 'hooked' : 'stand')) as State;
  /** `hooked`: a man on his feet and well, `dist` metres off, taken with the real hook (hold fire) from the real gun. */
  const hookDist = Number(params.get('dist') ?? 9);
  let hooking = false;
  const side = params.get('cam') === 'side';
  const approach = params.get('approach');
  const facing = approach === 'rear' ? Math.PI : approach === 'left' ? -Math.PI / 2 : approach === 'right' ? Math.PI / 2 : 0;
  const wall = params.get('wall') === '1';
  const stair = params.get('stair') === '1';
  const squad = params.get('squad') === '1';
  x.flingOn = params.get('fling') !== '0';
  // The weapon in hand (the katana's scenes are its own), and the energy blade.
  const bayonet = kind.startsWith('furrow');
  let weapon = (params.get('weapon') ?? (bayonet ? 'furrow' : state === 'hooked' ? 'gaff' : null)) as WeaponId | null;
  if (weapon) {
    ctx.weapons.give(weapon);
    ctx.weapons.switchTo(weapon);
  }
  if (bayonet && weapon === 'furrow') {
    for (const mod of ['furrowBayonet', 'furrowLong', 'furrowScope'] as const) {
      if (mod !== 'furrowBayonet' && params.get(mod) !== '1') continue;
      ctx.weapons.grantMod?.(mod);
      ctx.weapons.fitMod?.(mod, true);
    }
  }
  if (weapon === 'gaff') (ctx.weapons as unknown as { setGaffHook(on: boolean): void }).setGaffHook(true);
  if (params.get('energy') === '1') {
    ctx.weapons.grantMod?.('swordEnergy');
    ctx.weapons.fitMod?.('swordEnergy', true);
  }
  const armed = params.get('armed') === '1';
  const wears = params.get('pose') as PostureName | null;
  /** Turned away: the player is at his back, or at the feet of a man on the floor. */
  const away = params.get('behind') === '1';
  const airYaw = Number(params.get('facing') ?? (away ? Math.PI : 0));
  const shield = params.get('shield');
  const blade = x.scenes.find(sc => sc.id === kind)?.blade === true;

  const p = ctx.player;
  p.maxHealth = p.health = 1e6;
  const playerAt = state === 'hooked' ? new THREE.Vector3(0, 0, VICTIM_AT.z + hookDist) : state === 'air' ? new THREE.Vector3(0, 4.1, VICTIM_AT.z + 1.05) : state === 'panic'
    ? new THREE.Vector3(0, 0, VICTIM_AT.z + 1.5)
    : state === 'back'
      ? new THREE.Vector3(0, 0, VICTIM_AT.z + 1.6)
      : state === 'flee'
        ? new THREE.Vector3(0, 0, VICTIM_AT.z + 2.0)
        : PLAYER_AT.clone();
  const phys = params.get('phys') === '1';
  // The HUD's text fades in on real time, which a frozen clock does not stop: hidden unless asked for (or woken, below).
  const ui = document.getElementById('ui');
  const showHud = (on: boolean): void => {
    if (ui) ui.style.visibility = on ? '' : 'hidden';
  };
  showHud(params.get('hud') === '1');
  if (params.get('vm') === '0') ctx.render.viewScene.visible = false;
  p.teleport(playerAt, 0);
  p.yaw = 0;
  p.pitch = state === 'floor' || state === 'downed' || state === 'fours' ? -0.58 : state === 'kneel' || state === 'cower' ? -0.32 : -0.12;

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
  const born = o.enlistInto(own, type, victimAt.clone());
  if (!born) throw new Error('executions sandbox: no victim spawned');
  let e = born;
  if (params.get('helmet') === '0') {
    // Start with the headgear already gone, including its armour hit region.
    (e.char as { shedHeadgear?(out: THREE.Object3D[]): number }).shedHeadgear?.([]);
    e.plates = e.plates.filter(plate => {
      if (!plate.spec.regions.includes('head')) return true;
      plate.mesh.visible = false;
      if (!plate.worn) plate.mesh.removeFromParent();
      return false;
    });
  }
  let s = o.soldierOf(e)!;
  const friends: Soldier[] = [];
  if (squad) {
    const q = o.muster(4, new THREE.Vector3(0, 0, VICTIM_AT.z - 12));
    for (let i = 0; i < 4; i++) {
      const f = o.enlistInto(q, 'trooper', new THREE.Vector3(-1.5 + i, 0, VICTIM_AT.z - 12));
      const fs = f ? o.soldierOf(f) : undefined;
      if (fs) friends.push(fs);
    }
  }

  // A man killed in view well before the scene (off with `warm=0`), so what a page's first kill draws (gore, blood, the
  // corpse) is compiled before it. Without it a frozen-clock picture caught, in some runs, a frame drawn while those shaders
  // were still compiling (they compile on real time while the frozen clock steps frames at once): dark and smeared, at the
  // kill or a quarter second after. His body lies small in the background, right of the victim.
  const WARM_AT = new THREE.Vector3(5, 0, VICTIM_AT.z - 8);
  const warm = params.get('warm') !== '0' ? o.enlistInto(o.muster(1, WARM_AT.clone()), 'trooper', WARM_AT.clone()) : null;
  let warmed = false;

  /** Holds him where he was put, in his state, until `play`. */
  let holding = true;
  let awake = false;
  let knockedDown = false;
  let downedLandedFrames = 0;
  let positionedForDowned = false;
  let downedReadyFrames = 0;
  /** His own `holdout` from before the hold, while the hold stands in for it (null: not standing in). */
  let heldOut: boolean | null = null;
  const hold = (): void => {
    if (s.executing) holding = false;
    if (!holding || !e.alive) return;
    if (state === 'downed') {
      // Knock him into a real physics ragdoll on the floor (as a Sparta kick does) once the player is on the ground.
      if (!knockedDown && frames >= HOLD_FRAMES && (side || p.state === 'ground')) {
        knockedDown = true;
        if (shield !== '1') o.dropWeapon(s, false);
        e.scriptedNpc = false;
        e.dummy = false;
        e.downed = true;
        e.health = Math.max(1, Math.round(e.maxHealth * 0.45));
        ctx.gore.knockdown?.(e.char, {
          velocity: new THREE.Vector3(0.35, 0.35, -2.2),
          impact: { dir: new THREE.Vector3(0.15, -0.1, -0.98).normalize(), strength: 2.2 },
          lie: 99,
        });
      }
      if (!knockedDown) {
        e.scriptedNpc = true;
        e.dummy = true;
        e.mode = 'hold';
        e.position.copy(victimAt);
        e.velocity.set(0, 0, 0);
        e.yaw = 0;
        e.attack = null;
        if (!side && frames < HOLD_FRAMES - 10) p.teleport(playerAt, 0);
      } else {
        // Wait until the ragdoll's skull has physically landed on the concrete floor, then place the player ONCE
        // beside his live skull (clear of his legs) and aim down at it so `p.state === 'ground'` settles cleanly.
        const headBone = e.char.bones[HB.head];
        if (headBone) {
          headBone.updateWorldMatrix(true, false);
          const hp = new THREE.Vector3().setFromMatrixPosition(headBone.matrixWorld);
          if (hp.y < 0.55) downedLandedFrames++;
          if (!positionedForDowned && downedLandedFrames >= 30) {
            positionedForDowned = true;
            p.teleport(new THREE.Vector3(hp.x + 1.05, 0, hp.z + 0.85), 0);
          }
          if (positionedForDowned) {
            downedReadyFrames++;
            const d = hp.clone().sub(p.eye);
            p.yaw = Math.atan2(-d.x, -d.z);
            p.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
            const cp = Math.cos(p.pitch);
            (p.forward as THREE.Vector3).set(-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp);
          }
        }
      }
      return;
    }
    // His brain off while he waits, so two runs of a picture are the same; `wake()` turns it on (the prompt's still: a man
    // in a script is no target). `play()` turns it on too, as the scene starts. His place is held either way.
    e.scriptedNpc = !awake && !(phys && frames >= HOLD_FRAMES);
    // Stands where he was put (the Test Range's dummy rule): his brain runs, his feet do not walk in place.
    e.dummy = true;
    // On the floor his posture says what he is doing there (`worn`): moving, or still with a pistol or without.
    e.mode = wears?.startsWith('floorCrawl') ? 'point' : 'hold';
    if (wears?.startsWith('floorCrawl')) s.injuries.limp = wears === 'floorCrawlRight' ? -1 : 1;
    if (wears === 'floorFire') s.weapon = 'sidearm';
    e.position.copy(victimAt);
    e.velocity.set(0, 0, state === 'flee' ? -6 : 0);
    e.yaw = state === 'air' ? airYaw : away || state === 'back' || state === 'flee' ? Math.PI : facing;
    e.attack = null;
    // A man on his feet with his gun keeps it until the scene starts. A kill nearby (the warm-up's) still scares him and
    // the morale tick would break him about half a second later, dropping the gun (`Outpost.collapse`), and a scene that
    // needs it (the katana's disarm) would not be offered. `collapse` passes over a man holding out, so he holds out while
    // held; a panicked man's morale stays where it was put. `play()` gives him back his own `holdout`.
    if ((state === 'stand' || state === 'air' || state === 'panic') && s.weapon !== 'none') {
      heldOut ??= s.holdout;
      s.holdout = true;
      if (state === 'panic') {
        s.morale = 20;
        s.state = 'panicked';
      }
    }
    // A prisoner, cowering, or fleeing man holds his state's posture as in the game.
    if (wears || state === 'kneel' || state === 'cower' || state === 'flee') pose(e, wears ?? POSTURE[state]);
    // Friends hold still too, facing him, so every picture is the same.
    for (const f of friends) {
      f.e.scriptedNpc = true;
      f.e.mode = 'hold';
      f.e.velocity.set(0, 0, 0);
      f.e.attack = null;
    }
    if (!side && (state === 'air' || frames < HOLD_FRAMES)) {
      p.teleport(playerAt, 0);
      p.yaw = 0;
      p.pitch = state === 'air' ? -1.19 : state === 'floor' || state === 'fours' ? -0.58 : state === 'kneel' || state === 'cower' ? -0.32 : -0.12;
    }
  };

  const POSTURE: Record<State, PostureName> = {
    hooked: 'stand', stand: 'stand', kneel: 'kneel', cower: 'cower', panic: 'stand', floor: 'downed', downed: 'stand', fours: 'stand', back: 'stand', flee: 'flee', air: 'stand',
  };
  const putInState = (st: State): void => {
    state = st;
    const b = s.injuries;
    s.surrendered = false;
    s.fate = 'none';
    s.corner = 'none';
    if (st === 'air' || st === 'hooked') {
      b.condition = 'healthy';
    } else if (st === 'stand') {
      if (creature) e.health = e.maxHealth * 0.35;
      else b.condition = 'mortal';
      b.mortalUntil = Infinity;
      b.nextStumble = Infinity;
      if (weapon === 'sword' && !armed && shield !== '1' && s.weapon !== 'none') o.dropWeapon(s, false);
    } else if (st === 'kneel') {
      own.leave(s);
      s.fate = 'surrender';
      o.onSurrender(s);
      // Given up: his gun on the floor, as the morale code leaves it (`Outpost.collapse`).
      if (shield !== '1') o.dropWeapon(s, false);
    } else if (st === 'cower') {
      own.leave(s);
      s.fate = 'flee';
      s.corner = 'cower';
      if (shield !== '1') o.dropWeapon(s, false);
    } else if (st === 'panic') {
      s.morale = 20;
      s.state = 'panicked';
      if (weapon === 'sword' && !armed && shield !== '1' && s.weapon !== 'none') o.dropWeapon(s, false);
    } else if (st === 'floor') {
      if (creature) {
        for (const region of ['shinL', 'shinR'] as const) {
          enemies.model.sever(e, region, { amount: 0, type: 'slash', point: e.position.clone(), dir: new THREE.Vector3(1, 0, 0), force: 20, source: 'lab', region }, null);
        }
      } else b.floored = true;
    } else if (st === 'fours') {
      // Start inside the real prone recovery and hold it for the sandbox's settle time.
      e.health = Math.max(1, Math.round(e.maxHealth * .45));
      e.rising = e.stagger = 120;
      e.char.anim.getUp?.('prone', 120, .5, .32);
      if (shield !== '1') o.dropWeapon(s, false);
    } else if (st === 'downed') {
      knockedDown = false;
    } else if (st === 'back') {
      b.condition = 'healthy';
      e.yaw = Math.PI;
    } else if (st === 'flee') {
      own.leave(s);
      s.fate = 'flee';
      s.morale = 0;
      s.state = 'broken';
      if (shield !== '1') o.dropWeapon(s, false);
      e.yaw = Math.PI;
      e.velocity.set(0, 0, -6);
    }
    if (shield === '0' && e.shield) {
      o.dropShield(s);
      e.shield = false;
    }
    pose(e, wears ?? POSTURE[st]);
  };
  putInState(state);

  // Side camera: the victim and the room, the first-person arms not drawn.
  const midpoint = new THREE.Vector3().addVectors(playerAt, VICTIM_AT).multiplyScalar(0.5);
  const seatPos = new THREE.Vector3(midpoint.x + (blade ? 3.4 : 2.4), 1.3, midpoint.z);
  if (side) {
    const look = new THREE.Vector3(midpoint.x, 1.0, midpoint.z).sub(seatPos);
    ctx.camera.setSeat({ position: seatPos, yaw: Math.atan2(-look.x, -look.z), pitch: Math.atan2(look.y, Math.hypot(look.x, look.z)), roll: 0, shake: 0 });
    ctx.render.viewScene.visible = false;
  }

  // Frame times: the game's own CPU time per frame, in a ring made once; the second before the scene is the idle baseline.
  const RING = 1024;
  const ms = new Float32Array(RING);
  const inScene = new Uint8Array(RING);
  let at = 0;
  let firstScene = -1;
  let frames = 0;
  let settle = SETTLE_FRAMES;
  const api = {
    ready: false,
    ctx, game, o, x,
    get s() { return s; },
    victim: () => e,
    /** Hides (or restores) the player's gun, viewmodel, and HUD. */
    hideView(hide = true): void {
      ctx.render.viewScene.visible = !hide;
      showHud(!hide);
    },
    /** Free orbit camera around a world point (independent of the player's eye); pass null to release. */
    orbit(
      target: readonly [number, number, number] | { x: number; y: number; z: number } | null,
      yaw = 0,
      pitch = 0.25,
      dist = 0.65,
    ): void {
      if (!target) {
        ctx.camera.setSeat(null);
        return;
      }
      const tx = Array.isArray(target) ? target[0] : (target as { x: number; y: number; z: number }).x;
      const ty = Array.isArray(target) ? target[1] : (target as { x: number; y: number; z: number }).y;
      const tz = Array.isArray(target) ? target[2] : (target as { x: number; y: number; z: number }).z;
      const cp = Math.cos(pitch);
      const pos = new THREE.Vector3(
        tx + Math.sin(yaw) * cp * dist,
        ty + Math.sin(pitch) * dist,
        tz + Math.cos(yaw) * cp * dist,
      );
      const look = new THREE.Vector3(tx - pos.x, ty - pos.y, tz - pos.z);
      ctx.render.viewScene.visible = false;
      ctx.camera.setSeat({
        position: pos,
        yaw: Math.atan2(-look.x, -look.z),
        pitch: Math.atan2(look.y, Math.hypot(look.x, look.z)),
        roll: 0,
        shake: 0,
      });
      ctx.camera.syncSeat();
    },
    /** His brain on (and the player let stand), for a still of the prompt before any scene. */
    wake(): void {
      awake = true;
      showHud(true);
    },
    /** A fresh victim (creatures only) for another scene on the same page: `ready` goes false until it stands in its state. */
    again(k: ExecId, st: State, w: WeaponId | null = null): void {
      if (!creature) throw new Error('executions sandbox: again() is for creatures');
      x.reset();
      enemies.reset();
      ctx.gore.clear?.();
      const next = enemies.spawn(type, victimAt.clone());
      if (!next) throw new Error('executions sandbox: no victim spawned');
      e = next;
      s = standIn(e);
      s.clear();
      s.weapon = 'none';
      kind = k;
      weapon = w ?? 'smg';
      ctx.weapons.give(weapon);
      ctx.weapons.switchTo(weapon);
      if (weapon === 'furrow') {
        ctx.weapons.grantMod?.('furrowBayonet');
        ctx.weapons.fitMod?.('furrowBayonet', true);
      }
      holding = true;
      awake = false;
      api.ready = false;
      // The page is warm by now: long enough to land, and for the pose to reach the bones.
      settle = 50;
      frames = downedLandedFrames = downedReadyFrames = 0;
      positionedForDowned = false;
      playerAt.set(0, 0, VICTIM_AT.z + (st === 'back' ? 1.6 : 2));
      ctx.camera.setSeat(null);
      putInState(st);
    },
    /** Starts the scene, exactly as a tap of F does. */
    play(k: ExecId = kind, st?: State): boolean {
      if (st && st !== state) putInState(st);
      holding = false;
      if (heldOut !== null) {
        s.holdout = heldOut;
        heldOut = null;
      }
      e.scriptedNpc = false;
      e.dummy = false;
      if (state === 'hooked') {
        x.force = k;
        // `bare=1`: the armour gone and nearly dead, so a heavy man can be hauled.
        if (params.get('bare') === '1') {
          for (const pl of e.plates) {
            pl.hp = 0;
            pl.mesh.visible = false;
          }
          e.health = e.maxHealth * 0.3;
        }
        if (away) e.yaw = Math.PI;
        hooking = true;
        p.yaw = 0;
        p.pitch = Math.atan2(e.center.y + 0.08 - p.eye.y, hookDist);
        ctx.input.simulate('fire', true);
        return true;
      }
      if (state === 'air') e.yaw = airYaw;
      else if (away || state === 'back' || state === 'flee') e.yaw = Math.PI;
      if (state === 'flee') e.velocity.set(0, 0, -6);
      if (side && state !== 'downed') {
        // The spot check and the reach ask for the player's own view: a seat keeps the camera, not the player.
        p.yaw = 0;
        p.pitch = state === 'air' ? -1.19 : state === 'floor' || state === 'fours' ? -0.58 : state === 'kneel' || state === 'cower' ? -0.32 : -0.12;
        const cp = Math.cos(p.pitch);
        (p.forward as THREE.Vector3).set(-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp);
      }
      if (side && state === 'downed') {
        const headBone = e.char.bones[HB.head];
        if (headBone) {
          headBone.updateWorldMatrix(true, false);
          const hp = new THREE.Vector3().setFromMatrixPosition(headBone.matrixWorld);
          const mid = new THREE.Vector3(hp.x + 0.28, 0.65, hp.z + 0.22);
          const pos = new THREE.Vector3(hp.x - 1.55, 1.15, hp.z + 1.85);
          const look = mid.clone().sub(pos);
          ctx.camera.setSeat({ position: pos, yaw: Math.atan2(-look.x, -look.z), pitch: Math.atan2(look.y, Math.hypot(look.x, look.z)), roll: 0, shake: 0 });
        }
      }
      if (state === 'air') {
        x.force = k;
        p.teleport(playerAt, 0);
        p.pitch = -1.19;
        ctx.input.simulate('slide', true);
        setTimeout(() => ctx.input.simulate('slide', false), 140);
        return true;
      }
      return x.startOn(s, k);
    },
    metrics() {
      const m = x.readMetrics();
      // The scene's frames, and the 60 frames (about a second) just before its first.
      let sum = 0, n = 0, worst = 0, idleSum = 0, idleN = 0;
      const from = Math.max(0, at - RING);
      for (let i = from; i < at; i++) {
        const k = i % RING;
        if (inScene[k]) {
          sum += ms[k]!;
          n++;
          worst = Math.max(worst, ms[k]!);
        } else if (firstScene >= 0 && i < firstScene && i >= firstScene - 60) {
          idleSum += ms[k]!;
          idleN++;
        }
      }
      return {
        ...m,
        frameMs: n ? +(sum / n).toFixed(3) : NaN,
        idleMs: idleN ? +(idleSum / idleN).toFixed(3) : NaN,
        worstMs: n ? +worst.toFixed(2) : NaN,
        state, type, kind,
      };
    },
  };
  (window as unknown as { __exec: typeof api }).__exec = api;
  (window as unknown as { __op2: unknown }).__op2 = { ctx, game, stats: () => game.stats() };

  const tick = (): void => {
    frames++;
    hold();
    // The trigger is held until a scene has him.
    if (hooking && x.active) {
      hooking = false;
      ctx.input.simulate('fire', false);
    }
    if (warm && !warmed && frames > HOLD_FRAMES) {
      warmed = true;
      o.killOutright(warm, { amount: 999, type: 'melee', point: warm.center.clone(), dir: new THREE.Vector3(0, 0, -1), force: 25, source: 'lab', region: 'chest' });
    }
    const downedOk = state !== 'downed' || downedReadyFrames >= 25;
    // A dive starts above him. All other scenes wait until the player has reached the ground.
    if (holding && frames > (state === 'air' ? 55 : settle) && downedOk && (state === 'air' || p.state === 'ground') && (!phys || e.physical)) api.ready = true;
    const k = at % RING;
    // The game's own last frame CPU time, read directly (`stats()` builds an object every call).
    ms[k] = (game as unknown as { cpuMs: number }).cpuMs;
    inScene[k] = x.active ? 1 : 0;
    if (x.active && firstScene < 0) firstScene = at;
    at++;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
