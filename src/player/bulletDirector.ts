import { Quaternion, Vector3 } from 'three';
import type { Ctx } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { messBudget } from '../gore/mess';
import type { WeaponDef } from '../weapons/data';
import { BulletCam } from './bulletCam';
import { radius, shapeOf, ShotVisual, type ProjectileShape, type Shape } from './shotVisual';

const SCALE = 'bulletCam';
interface Finish {
  frame: number;
  uid: number;
  start: Vector3;
  point: Vector3;
  dir: Vector3;
  kind: Shape;
  spread: Vector3[];
}

/** Presentation only. Never dispatch combat, roll damage, or synthesize trigger input. */
export class BulletDirector {
  enabled = true;
  private pending: Finish | null = null;
  private volley?: WeaponDef;
  private readonly origin = new Vector3();
  private readonly rays: Vector3[] = [];
  private count = 0;
  private lethalIndex = -1;
  private encounter = -1;
  private clearFrame = -1;
  private blockedFrame = -1;
  private live: { shot: Finish; cam: BulletCam; seconds: number } | null = null;
  private readonly visual = new ShotVisual();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private lines?: import('three').Object3D;
  private hud: HTMLElement | null = null;
  private visibility = '';

  constructor(private readonly ctx: Ctx) {
    const { events, time } = ctx;
    events.on('enemy:killed', ({ enemy, damage: d }) => {
      // A later kill in this same step must not credit an earlier shot with the clear.
      this.pending = null;
      const def = this.volley;
      if (!def || d.source !== def.id || d.throughWall || d.trick === 'bank'
        || (d.type !== 'bullet' && d.type !== 'pellet')) return;
      this.lethalIndex = this.count - 1;
      this.record(shapeOf(def), this.origin, d.point, d.dir, enemy);
    });
    events.on('wave:clear', () => { this.clearFrame = time.frame; });
    events.on('wave:start', () => this.cancel());
    events.on('run:start', () => this.cancel());
    events.on('game:state', () => this.cancel());
    events.on('player:died', () => this.cancel());
    events.on('player:damaged', () => { this.blockedFrame = time.frame; this.cancel(); });
  }

  private eligible(): boolean {
    const c = this.ctx;
    return this.enabled && !c.coop && !c.pvp?.active && c.game?.state === 'playing'
      && c.player.alive && !c.player.parked && !c.campaign?.inCutscene && c.time.frame !== this.blockedFrame
      && (typeof document === 'undefined' || !document.hidden);
  }

  encounterCleared(uid: number): void {
    this.encounter = uid;
  }

  beginVolley(def: WeaponDef, start: Vector3): void {
    this.volley = undefined;
    if (this.live || !this.eligible() || def.load === 'flash' || def.load === 'rubber') return;
    this.volley = def;
    this.origin.copy(start);
    this.count = 0;
    this.lethalIndex = -1;
  }

  ray(dir: Vector3): void {
    if (!this.volley || this.volley.pellets <= 1) return;
    (this.rays[this.count++] ??= new Vector3()).copy(dir);
  }

  endVolley(): void {
    if (this.pending && this.lethalIndex >= 0 && this.volley) {
      for (let i = 0; i < this.count; i++)
        if (i !== this.lethalIndex) this.pending.spread.push(this.rays[i].clone());
    }
    this.volley = undefined;
  }

  projectile(kind: ProjectileShape, start: Vector3, point: Vector3, dir: Vector3, enemy: EnemyInstance): void {
    if (!this.live && this.eligible()) this.record(kind, start, point, dir, enemy);
  }

  private record(kind: Shape, start: Vector3, point: Vector3, dir: Vector3, enemy: EnemyInstance): void {
    if (enemy.machine || enemy.isBoss) return;
    this.pending = { kind, uid: enemy.uid, frame: this.ctx.time.frame, start: start.clone(), point: point.clone(), dir: dir.clone(), spread: [] };
  }

  /** Called after waves and combat. A projectile can arrive one step after the wave's check. */
  resolve(): void {
    const shot = this.pending;
    if (!shot) return;
    const c = this.ctx;
    if (!this.eligible() || c.time.frame - shot.frame > 1) { this.pending = null; return; }
    const clear = this.clearFrame === c.time.frame;
    if (!clear) {
      if (!c.campaign?.active) return;
      if (c.enemies.remaining > 0 && (this.encounter !== shot.uid || c.enemies.alive.some(e =>
        e.alive && e.position.distanceToSquared(c.player.position) < 18 * 18))) return;
    }
    this.pending = null;
    if (clear && messBudget().clearAtBreak) return;
    const delta = new Vector3();
    const cam = BulletCam.replay(shot.start, shot.point, shot.dir, radius[shot.kind],
      (a, b) => !c.physics.sweepCapsule(a, 0.1, 0, delta.subVectors(b, a)));
    if (!cam) return;
    this.live = { shot, cam, seconds: 0 };
    this.hud = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('#ui .hud') : null;
    if (this.hud) {
      this.visibility = this.hud.style.visibility;
      this.hud.style.visibility = 'hidden';
    }
    c.time.pushScale(SCALE, 0, 0, 0, true);
    c.audio.play('bullet_whizz', { pitch: 0.65, unaffectedByTime: true });
  }

  /** Hold the resolved frame during the flyby. On impact, run the real player and
   * weapon clocks together: held auto, release and a fresh burst all use normal cadence. */
  advance(): boolean {
    const live = this.live;
    if (!live) return false;
    const c = this.ctx;
    if (!this.eligible() || c.input.pressed('jump') || c.input.pressed('dash') || c.input.pressed('reload')) {
      this.cancel();
      return false;
    }
    const flying = live.seconds < live.cam.contact;
    live.seconds += c.time.realDt;
    if (flying && c.input.pressed('fire')) live.seconds = live.cam.contact;
    if (live.seconds >= live.cam.duration) { this.cancel(); return false; }
    if (live.seconds < live.cam.contact) {
      c.input.consumeLook();
      return true;
    }
    if (flying) c.time.pushScale(SCALE, 0.44, 0, 0, true);
    return false;
  }

  /** Borrow the lens for one draw. The next weapon ray always sees the player's camera. */
  draw(): boolean {
    const live = this.live;
    if (!live) return false;
    const { shot, seconds, cam } = live;
    const { render } = this.ctx;
    const { camera, viewScene } = render;
    const fov = camera.fov;
    const visible = viewScene.visible;
    this.position.copy(camera.position);
    this.rotation.copy(camera.quaternion);
    cam.sample(seconds);
    const model = seconds < cam.contact ? this.visual.place(shot.kind, cam, shot.spread, seconds / cam.contact) : null;
    const lines = model && (this.lines ??= render.scene.getObjectByName('fx.lines'));
    const tracers = lines?.visible;
    try {
      if (lines) lines.visible = false;
      if (model) render.scene.add(model);
      viewScene.visible = false;
      camera.position.copy(cam.eye);
      camera.lookAt(cam.look);
      camera.fov = cam.fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      render.render();
    } finally {
      if (lines) lines.visible = !!tracers;
      model?.removeFromParent();
      viewScene.visible = visible;
      camera.position.copy(this.position);
      camera.quaternion.copy(this.rotation);
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    }
    return true;
  }

  private cancel(): void {
    this.pending = null;
    this.volley = undefined;
    this.clearFrame = this.encounter = -1;
    if (!this.live) return;
    this.live = null;
    this.ctx.time.popScale(SCALE);
    if (this.hud) this.hud.style.visibility = this.visibility;
    this.hud = null;
  }
}
