/**
 * In-engine cutscenes: the camera on rails, with the body parked somewhere safe and the on-foot HUD put away. It borrows the gunner's
 * seat for all of this, because a seat is exactly a view that is not the player's.
 *
 * Black is the mission's curtain, not the film's. It outlives the seat, so nothing shows between a film ending and whatever comes next
 * being ready, and the seat's own first frame comes up out of it.
 */
import * as THREE from 'three';
import type { CharacterInstance, Ctx, LocomotionInput, SeatView } from '../core/contracts';
import { clamp, smoothstep } from '../core/math';
import type { EnemyManager } from '../enemies/EnemyManager';
import { ModelMaterials } from '../progression/modelkit';
import type { CampaignHud } from './hud';
import { CommanderOfficerModel } from './outpost/commanderModel';
import { OutpostFilm } from './outpost/film';
import type { Cutscene, Mark, Shot } from './types';

/** A press this soon after the cut is the tail of whatever the player was doing. */
const SKIP_AFTER = 0.5;
/** Seconds up from black once a film has handed back. */
const LIFT_SECONDS = 0.9;
/** How much of a nearby shake reaches the film's camera, unless the shot says otherwise. */
const SHAKE = 0.4;
/** The longest a shot waits past its end for its line. */
const HOLD_MOST = 5;
const STILL: LocomotionInput = { speed: 0, moveX: 0, moveZ: 0, aimYaw: 0, aimPitch: 0, grounded: true };

const _eye = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _to = new THREE.Vector3();

export class CutscenePlayer {
  private readonly view: SeatView = { position: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, shake: SHAKE };
  private scene: Cutscene | null = null;
  private index = 0;
  private clock = 0;
  private total = 0;
  private done: ((skipped: boolean) => void) | null = null;
  private figure: CharacterInstance | null = null;
  private officerFigure: CommanderOfficerModel | null = null;
  private outpost: OutpostFilm | null = null;
  private lockedBlack = false;
  /**
   * Co-op: asked when this player presses skip. True ends the film here and now, as it does alone; false leaves it running (the
   * press was a vote, and net/mission.ts ends every screen's film together). Unset alone.
   */
  askSkip: (() => boolean) | null = null;

  constructor(private readonly ctx: Ctx, private readonly ui: CampaignHud) {}

  get playing(): boolean {
    return this.scene !== null;
  }

  private setViewVisible(visible: boolean): void {
    const { viewScene, scene } = this.ctx.render ?? {};
    if (viewScene) viewScene.visible = visible;
    // The light that says "a pickup is here" is for a player on his feet.
    const columns = scene?.getObjectByName?.('pickup-columns');
    if (columns) columns.visible = visible;
  }

  /** `from`: seconds into it, for a co-op player who arrives while it runs. Past its end, it is over at once. */
  play(scene: Cutscene, done: (skipped: boolean) => void, from = 0): void {
    const { camera, hud, player, weapons } = this.ctx;
    // Co-op: a film sent again while it runs (a catch-up that crossed its start) is the one already playing.
    if (this.scene) this.release(false);
    this.lockedBlack = false;
    this.scene = scene;
    this.index = this.clock = this.total = 0;
    this.done = done;
    for (let left = from; left > 0;) {
      const seconds = scene.shots[this.index]!.seconds;
      if (left < seconds) {
        this.clock = left;
        break;
      }
      left -= seconds;
      if (++this.index >= scene.shots.length) {
        this.scene = null;
        this.done = null;
        done(false);
        return;
      }
    }
    this.total = from;
    // An execution under way (it always parks the player) ends first, its kill counted (enemies/outpost/executions).
    if (player.parked) this.ctx.events?.emit('execution:abort', { reason: 'cutscene' });
    player.park(player.position);
    weapons.setHolstered(true);
    this.setViewVisible(false);
    camera.setSeat(this.view);
    hud.seat(this.ui.cinema);
    if (scene.shots.some(s => s.outpost) && typeof this.ctx.render?.materials?.patch === 'function') {
      this.outpost = new OutpostFilm(this.ctx);
    }
    if (scene.figure) this.stage(scene.figure);
    this.cut();
    this.frame();
  }

  /** One man at the glass. He is a body with no brain, so nothing in the fight can see him. */
  private stage(at: Mark): void {
    const { ctx } = this;
    if (typeof ctx.render?.materials?.patch === 'function') {
      const officer = new CommanderOfficerModel(new ModelMaterials(ctx));
      officer.root.position.set(...at.at);
      officer.root.rotation.y = at.yaw ?? 0;
      ctx.render.scene.add(officer.root);
      officer.update(0.016, { pose: 'idle' });
      this.officerFigure = officer;
      return;
    }
    const char = ctx.characters.spawn('trooper');
    char.root.position.set(...at.at);
    char.root.rotation.y = at.yaw ?? 0;
    ctx.render.scene.add(char.root);
    char.anim.setLocomotion(STILL);
    (ctx.enemies as EnemyManager).outpost?.commander.props.fit(char, 'cap');
    this.figure = char;
  }

  private strike(): void {
    if (this.officerFigure) {
      this.officerFigure.root.removeFromParent();
      this.officerFigure.dispose();
      this.officerFigure = null;
    }
    const char = this.figure;
    if (!char) return;
    (this.ctx.enemies as EnemyManager).outpost?.commander.props.strip(char);
    char.root.removeFromParent();
    char.release();
    this.figure = null;
  }

  /** What changes only when the shot does. */
  private cut(): void {
    const shot = this.scene!.shots[this.index]!;
    this.outpost?.cut(shot.outpost);
    this.view.shake = shot.shake ?? SHAKE;
    this.ctx.camera.setZoom(shot.fov ?? null);
    this.ui.caption(shot.caption ?? '');
  }

  private shade(shot: Shot): void {
    const { fadeIn = 0, fadeOut = 0, seconds } = shot;
    const up = fadeIn > 0 ? 1 - this.clock / fadeIn : 0;
    const down = fadeOut > 0 ? 1 - (seconds - this.clock) / fadeOut : 0;
    this.ui.curtain(clamp(Math.max(up, down)));
  }

  private frame(dt = 0): void {
    const shot = this.scene!.shots[this.index]!;
    const u = clamp(this.clock / shot.seconds);
    const t = shot.via ? u : smoothstep(0, 1, u);
    const v = this.view;
    v.position.lerpVectors(_a.set(...shot.from), _b.set(...shot.to), t);
    if (shot.via) {
      // Quadratic Bézier. Keep the look target independent of the camera arc.
      v.position.addScaledVector(_a.lerp(_b, 0.5).sub(_eye.set(...shot.via)), -2 * t * (1 - t));
    }
    _eye.lerpVectors(_a.set(...shot.lookFrom), _b.set(...shot.lookTo), t);
    _to.subVectors(_eye, v.position);
    v.yaw = Math.atan2(-_to.x, -_to.z);
    v.pitch = Math.atan2(_to.y, Math.hypot(_to.x, _to.z));
    this.outpost?.frame(shot, u, v.position, dt);
    if (this.officerFigure) {
      const gesture = shot.outpost === 'point';
      this.officerFigure.update(dt, {
        pose: gesture && u > 0.32 && u < 0.8 ? 'point' : 'idle',
        lookYaw: gesture ? 0.42 - 0.5 * smoothstep(0, 0.32, u) : 0,
      });
    }
    this.shade(shot);
    this.ctx.camera.syncSeat();
  }

  update(dt: number): void {
    const { scene } = this;
    if (!scene) return;
    this.ctx.weapons?.setHolstered?.(true);
    this.setViewVisible(false);
    if (scene.simulationTime) dt = this.ctx.time.dt;
    this.clock += dt;
    this.total += dt;
    this.figure?.anim.update(dt, 0);
    if (this.total > SKIP_AFTER && this.ctx.input.pressed('interact') && (this.askSkip?.() ?? true)) {
      this.stop(true);
      return;
    }
    while (this.clock >= scene.shots[this.index]!.seconds) {
      const { seconds, untilSpoken } = scene.shots[this.index]!;
      if (untilSpoken && this.clock < seconds + HOLD_MOST && this.ui.isSpeaking()) break;
      this.clock = untilSpoken ? 0 : this.clock - seconds;
      if (++this.index >= scene.shots.length) {
        this.stop(false);
        return;
      }
      this.cut();
    }
    this.frame(dt);
  }

  /** Co-op: the host's film is over, so this one is. Nothing happens if it already ended. */
  end(skipped: boolean): void {
    if (this.scene) this.stop(skipped);
  }

  private stop(skipped: boolean): void {
    const { ui } = this;
    const { endsBlack } = this.scene!;
    const done = this.done;
    this.release(endsBlack === true);
    ui.curtain(1);
    if (!endsBlack) ui.lift(LIFT_SECONDS);
    done?.(skipped);
  }

  private release(keepLocked = false): void {
    const { camera, hud, player, weapons } = this.ctx;
    const grace = this.scene?.simulationTime ? LIFT_SECONDS + 0.4 : 0;
    this.scene = null;
    this.done = null;
    this.outpost?.dispose();
    this.outpost = null;
    this.strike();
    this.ui.caption('');
    this.ui.votes('');
    camera.setSeat(null);
    camera.setZoom(null);
    hud.seat(null);
    if (keepLocked) {
      this.lockedBlack = true;
      weapons.setHolstered(true);
      this.setViewVisible(false);
      return;
    }
    this.lockedBlack = false;
    player.unpark(grace);
    this.setViewVisible(true);
    weapons.setHolstered(false);
  }

  /** A restart or a quit from the pause menu, with the film still running. */
  reset(): void {
    if (this.scene || this.lockedBlack) this.release(false);
  }
}
