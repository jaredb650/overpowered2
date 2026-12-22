import { MathUtils, Mesh, Quaternion, Vector3, type Material, type Object3D } from 'three';
import type { CharacterInstance, Ctx, DamageInfo } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { classifyError } from '../core/errors';
import { recordError } from '../core/diagnostics';
import { threatensPlayer, underThreat } from '../enemies/bulletThreat';
import { messBudget } from '../gore/mess';
import type { WeaponDef } from '../weapons/data';
import { ImpactReveal } from '../characters/anatomy/impactReveal';
import { BulletImpact } from './bulletImpact';
import { BulletSound } from './bulletSound';
import { BulletCam, ENTRY, STRETCH } from './bulletCam';
import type { RoundFinish } from './bulletVisual';
import { models, shapeOf, ShotVisual, type FollowUp, type PelletRay, type ProjectileShape, type Shape } from './shotVisual';

const SCALE = 'bulletCam';
const HANDS = 'bulletCamHands';
interface Pose {
  engaged: boolean;
  uid: number;
  original: Object3D;
  copy: Mesh;
}

interface Finish {
  pose?: Pose;
  frame: number;
  uid: number;
  start: Vector3;
  point: Vector3;
  dir: Vector3;
  kind: Shape;
  finish?: RoundFinish;
  hand: 1 | -1;
  chestY: number;
  spread: PelletRay[];
  stop?: number;
  impact?: BulletImpact;
  mixedPlate?: boolean;
  surface?: { char: CharacterInstance; reveal: ImpactReveal };
}

/** Presentation only. Never dispatch combat, roll damage, or synthesize trigger input. */
export class BulletDirector {
  enabled = true;
  private pending: Finish | null = null;
  private volley?: WeaponDef;
  private finish?: RoundFinish;
  private pose?: Pose;
  private buffered = false;
  private readonly followUps: FollowUp[] = [];
  private readonly offset = new Vector3();
  private readonly hideUntilHit: Object3D[] = [];
  private readonly hidden: Object3D[] = [];
  private readonly origin = new Vector3();
  private readonly rays: (PelletRay & { hits: Map<number, BulletImpact> })[] = [];
  private readonly surfaces = new Map<number, NonNullable<Finish['surface']>>();
  private readonly surfacePool: ImpactReveal[] = [];
  private contact?: BulletImpact;
  private readonly sound: BulletSound;
  private count = 0;
  private lethalIndex = -1;
  private encounter = -1;
  private clearFrame = -1;
  private blockedFrame = -1;
  private live: { shot: Finish; cam: BulletCam; seconds: number } | null = null;
  private readonly visual = new ShotVisual();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly traces: Object3D[] = [];
  private stretch = false;
  private spray?: Mesh;
  private film?: Material;
  private hud: HTMLElement | null = null;
  private visibility = '';

  /** Only a fresh press belongs to the replay. Keep a slide already in progress. */
  get stretching(): boolean { return this.stretch; }

  constructor(private readonly ctx: Ctx) {
    const { events, time } = ctx;
    this.sound = new BulletSound(ctx.audio);
    events.on('enemy:killed', ({ enemy, damage: d }) => {
      // A later kill in this same step must not credit an earlier shot with the clear.
      this.discardPending();
      if (this.live) return;
      const def = this.volley;
      if (!def || d.source !== def.id || d.throughWall || d.trick === 'bank'
        || (d.type !== 'bullet' && d.type !== 'pellet')) return;
      this.lethalIndex = this.count - 1;
      this.record(shapeOf(def), this.origin, d.point, d.dir, enemy, this.finish);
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

  /** Save the intact silhouette before severing or switching to a ragdoll.
   * Only the world-space skin belongs to this shot. Props share their original resources. */
  beforeDeath(enemy: EnemyInstance, hit: DamageInfo): void {
    const c = this.ctx;
    if (this.live || !this.eligible() || enemy.isBoss || enemy.machine || hit.throughWall ||
      (hit.type !== 'bullet' && hit.type !== 'pellet') || underThreat(c, enemy)) return;
    this.pose?.copy.geometry.dispose();
    this.pose = undefined;
    // Presentation must never interrupt the real death, including custom rigs.
    try {
      this.savePose(enemy);
    } catch (error) {
      recordError(classifyError(error), { stage: 'bullet-camera-pose', error });
    }
  }

  private savePose(enemy: EnemyInstance): void {
    const char = enemy.char;
    const copy = new Mesh(char.bakePose(), char.skinMaterial);
    this.pose = { engaged: threatensPlayer(this.ctx, enemy), uid: enemy.uid, original: char.root, copy };
    char.root.traverseVisible(part => {
      if (!(part instanceof Mesh) || part === char.mesh || 'isSkinnedMesh' in part || 'isInstancedMesh' in part) return;
      const prop = new Mesh(part.geometry, part.material);
      prop.matrixAutoUpdate = false;
      prop.matrix.copy(part.matrixWorld);
      copy.add(prop);
    });
  }

  private discardPending(): void {
    this.pending?.pose?.copy.geometry.dispose();
    this.pending = null;
  }

  /** Hand one fresh press during flight to the same buffer as a normal click. */
  takePress(): boolean {
    if (!this.buffered || !this.live || this.live.seconds < this.live.cam.contact) return false;
    this.buffered = false;
    return true;
  }

  beginVolley(def: WeaponDef, start: Vector3, raufoss = def.raufoss): void {
    this.volley = undefined;
    if (!this.eligible() || def.load === 'flash' || def.load === 'rubber') return;
    this.surfaces.clear();
    this.contact = undefined;
    this.volley = def;
    this.finish = raufoss ? 'raufoss' : def.load;
    this.origin.copy(start);
    this.count = 0;
    this.lethalIndex = -1;
  }

  /** The simulation already spent the ammo. Keep each real trajectory and stop,
   * including rays fired after the body has started falling. */
  followRay(source: string, origin: Vector3, dir: Vector3, end: Vector3, corpseAt?: number): void {
    const live = this.live;
    if (!this.volley || this.volley.id !== source) return;
    if (!live) {
      // Combat resolves the ray after the kill event, and reuses its hit vectors.
      const ray = this.rays[this.count - 1];
      if (ray) {
        ray.origin.copy(origin);
        ray.dir.copy(dir).normalize();
        ray.stop = Math.min(corpseAt ?? Infinity, origin.distanceTo(end));
      }
      return;
    }
    if (this.followUps.length >= 256) return;
    const delta = this.offset.subVectors(live.shot.point, origin);
    const plane = delta.dot(dir);
    const stop = Math.min(corpseAt ?? Infinity, origin.distanceTo(end));
    if (plane < 0 || stop < plane - 2.5 || delta.addScaledVector(dir, -plane).lengthSq() > 9) return;
    const kind = shapeOf(this.volley);
    const impact = this.contact;
    const contact = impact && origin.distanceTo(impact.point);
    const endAt = impact ? impact.resolve(kind, dir, contact!, stop, this.ctx.physics) : stop;
    this.followUps.push({
      kind, finish: this.finish, origin: origin.clone(), dir: dir.clone(), stop: endAt, plane, launch: live.seconds, impact, contact,
    });
  }

  ray(dir: Vector3): void {
    this.contact = undefined;
    if (this.live || !this.volley) return;
    const ray = this.rays[this.count++] ??= {
      origin: new Vector3(), dir: new Vector3(), stop: Infinity, hits: new Map<number, BulletImpact>(),
    };
    ray.hits.clear();
    ray.origin.copy(this.origin);
    ray.dir.copy(dir).normalize();
    ray.stop = Infinity;
  }

  /** A piercing pellet can cross several enemies before the killing pellet
   * identifies which body the camera will follow. Keep each entry distance. */
  pelletHit(source: string, uid: number, point: Vector3, normal?: Vector3, char?: CharacterInstance, bone?: number): BulletImpact | undefined {
    if (this.volley?.id !== source || (!this.count && !this.live)) return;
    const ray = this.rays[this.count - 1];
    if (this.live && (uid !== this.live.shot.uid || this.contact)) return;
    const impact = new BulletImpact(point, normal ?? ray?.dir ?? this.live!.shot.dir, bone === undefined ? undefined : char?.bones[bone]);
    this.contact = impact;
    if (!this.live) {
      if (!ray.hits.has(uid)) ray.hits.set(uid, impact);
      const skeleton = char?.mesh?.skeleton;
      if (char && skeleton?.boneMatrices && !this.surfaces.has(uid)) {
        const index = this.surfaces.size;
        const reveal = this.surfacePool[index] ??= new ImpactReveal();
        reveal.capture(skeleton);
        this.surfaces.set(uid, { char, reveal });
      }
    }
    return impact;
  }

  /** The wound planner has both sides of this contact while the strike is resolving. */
  pelletExit(source: string, entry: Vector3, exit: Vector3, spentAtExit?: Object3D): void {
    if (this.volley?.id === source && this.contact && this.contact.point.distanceToSquared(entry) < 0.0004)
      this.contact.recordExit(entry, exit, spentAtExit);
  }

  /** Later pellets can hit the newly dead target, debris, or another body. */
  pelletBodyHit(source: string, root: Object3D, point: Vector3, normal?: Vector3, char?: CharacterInstance, bone?: number, plate = false): void {
    const shot = this.live?.shot ?? this.pending;
    if (shot?.pose?.original !== root) return;
    const hit = this.pelletHit(source, shot.uid, point, normal, char, bone);
    if (hit && plate) hit.material = 'plate';
  }

  endVolley(): void {
    if (this.pending && this.lethalIndex >= 0 && this.volley) {
      const shot = this.pending;
      const lead = this.rays[this.lethalIndex];
      if (Number.isFinite(lead.stop)) shot.stop = lead.stop;
      shot.impact = lead.hits.get(shot.uid);
      shot.surface = this.surfaces.get(shot.uid);
      if (shot.surface) {
        // A pending shot can survive into the following frame. Do not recycle its pre-hit rows.
        this.surfacePool.splice(this.surfacePool.indexOf(shot.surface.reveal), 1);
      }
      for (let i = 0; i < this.count; i++) {
        if (i === this.lethalIndex) continue;
        const { origin, dir, stop, hits } = this.rays[i];
        const impact = hits.get(shot.uid);
        if (impact?.material === 'plate') shot.mixedPlate = true;
        shot.spread.push({ origin: origin.clone(), dir: dir.clone(), stop, impact,
          contact: impact && origin.distanceTo(impact.point) });
      }
    }
    this.contact = undefined;
    this.surfaces.clear();
    this.volley = undefined;
  }

  projectile(kind: ProjectileShape, start: Vector3, point: Vector3, dir: Vector3, enemy: EnemyInstance): void {
    if (!this.live && this.eligible()) this.record(kind, start, point, dir, enemy);
  }

  private record(kind: Shape, start: Vector3, point: Vector3, dir: Vector3, enemy: EnemyInstance, finish?: RoundFinish): void {
    if (enemy.machine || enemy.isBoss) return;
    this.discardPending();
    const pose = this.pose?.uid === enemy.uid ? this.pose : undefined;
    if (pose) this.pose = undefined;
    // Prefer the side the victim faces. This keeps their near shoulder and gun
    // from hiding the strike. The planner still tries the other side around cover.
    const hand = dir.x * Math.cos(enemy.yaw) - dir.z * Math.sin(enemy.yaw) < 0 ? -1 : 1;
    this.pending = {
      kind, finish, pose, hand, chestY: enemy.center.y, uid: enemy.uid, frame: this.ctx.time.frame,
      start: start.clone(), point: point.clone(), dir: dir.clone(), spread: [],
    };
  }

  /** Called after waves and combat. A projectile can arrive one step after the wave's check. */
  resolve(): void {
    if (this.pose) {
      this.pose.copy.geometry.dispose();
      this.pose = undefined;
    }
    // React immediately if reinforcements arrive or a distant guard acquires
    // the player during the reaction. The game is frozen during the approach.
    if (this.live && underThreat(this.ctx)) this.cancel();
    const shot = this.pending;
    if (!shot) return;
    const c = this.ctx;
    if (!this.eligible() || c.time.frame - shot.frame > 1) { this.discardPending(); return; }
    const clear = this.clearFrame === c.time.frame;
    const mission = c.campaign?.active && (c.enemies.remaining === 0 || this.encounter === shot.uid);
    if (!clear && !mission && !shot.pose?.engaged) return;
    if (underThreat(c)) { this.discardPending(); return; }
    if (clear && messBudget().clearAtBreak) { this.discardPending(); return; }
    const delta = new Vector3();
    const contacts: Vector3[] = [];
    for (const ray of shot.spread) {
      if (ray.contact !== undefined) contacts.push(ray.origin.clone().addScaledVector(ray.dir, ray.contact));
    }
    const cam = BulletCam.replay(shot.start, shot.point, shot.dir, models[shot.kind],
      (a, b) => !c.physics.sweepCapsule(a, 0.1, 0, delta.subVectors(b, a)), shot.hand, shot.chestY, contacts,
      !!shot.impact && shot.impact.material !== 'plate' && (shot.impact.exitDepth > 0 || (shot.stop ?? 0) > shot.start.distanceTo(shot.point) + 1e-5),
      shot.impact?.exitDepth);
    if (!cam) { this.discardPending(); return; }
    this.pending = null;
    if (shot.impact) shot.stop = shot.impact.resolve(shot.kind, shot.dir, cam.distance, shot.stop ?? cam.distance, c.physics);
    for (const ray of shot.spread) {
      if (ray.impact) ray.stop = ray.impact.resolve(shot.kind, ray.dir, ray.contact!, ray.stop, c.physics);
    }
    if (shot.surface) shot.surface.reveal.prepare(shot.surface.char.mesh.skeleton, shot.impact?.exitAge ?? 0.14);
    // The impact emitters have already been populated on the killing step.
    // Keep their clocks and visibility intact outside the borrowed draw.
    for (const part of c.render.scene.children) {
      if (part instanceof Mesh && !Array.isArray(part.material)) {
        if (part.name === 'fx.blood') this.spray = part;
        if (part.name === 'fx.bloodHose') this.film = part.material;
      }
      if (/^fx\.(lines|vapor|trailRings|waves)$/.test(part.name)) this.traces.push(part);
      if (part.userData.detachedFrame === shot.frame || /^fx\.(blood|bloodHose|puffs|streaks|flashes|chips|hose|smoke)(\.|$)/.test(part.name)) this.hideUntilHit.push(part);
    }
    this.live = { shot, cam, seconds: 0 };
    this.hud = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('#ui .hud') : null;
    if (this.hud) {
      this.visibility = this.hud.style.visibility;
      this.hud.style.visibility = 'hidden';
    }
    c.time.pushScale(SCALE, 0, 0, 0, true);
    this.sound.start();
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
    this.stretch = (this.stretch || c.input.pressed('slide')) && c.input.isDown('slide');
    const rate = this.stretch ? STRETCH : 1;
    live.seconds += c.time.realDt * rate;
    if (flying && c.input.pressed('fire')) {
      this.buffered = true;
      live.seconds = Math.max(live.seconds, live.cam.cut);
    }
    if (live.seconds >= live.cam.duration) { this.cancel(); return false; }
    if (flying) live.seconds = Math.min(live.seconds, live.cam.contact);
    this.sound.advance(live.seconds, live.cam.cut, live.cam.contact, live.shot.impact, live.shot.mixedPlate);
    if (live.seconds < live.cam.contact) {
      c.input.consumeLook();
      return true;
    }
    // Scale both clocks together when stretching so holding the key grants no extra shots.
    const world = live.cam.reactionScale(live.seconds);
    c.time.pushScale(HANDS, Math.max(0.23, world) * rate, 0, 0, true);
    c.time.pushScale(SCALE, world * rate, 0, 0);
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
    const flying = seconds < cam.contact;
    const long = shot.kind === 'stake' || shot.kind === 'spear';
    // The lead projectile can be spent while its neighbors are still flying.
    // A penetrating lead also keeps its flight until its own recorded stop.
    const stop = shot.stop ?? cam.distance;
    const age = seconds - cam.contact;
    this.visual.beginFrame();
    const spent = age > 0 && shot.impact?.outcome !== 'through' ? shot.impact : undefined;
    if (spent) this.visual.deform(shot.kind, spent, shot.dir, age);
    const showLead = spent ? false : stop > cam.distance + 1e-5 ? cam.travel <= stop
      : seconds <= cam.contact || (!long && seconds < cam.contact + ENTRY);
    const model = showLead || shot.spread.length
      ? this.visual.place(shot.kind, cam, shot.spread, seconds, shot.finish, showLead) : null;
    const burst = this.followUps.length ? this.visual.follow(this.followUps, seconds) : null;
    const fragments = this.visual.spentRounds();
    const surface = age >= 0 && age < 0.65 ? shot.surface : undefined;
    const drift = render.post.bulletDrift;
    const spray = this.spray?.material as Material | undefined;
    const entry = this.spray?.userData.replayEntry;
    const exit = this.spray?.userData.replayExit;
    const film = this.film;
    const density = film?.opacity ?? 1;
    const opacity = spray?.opacity ?? 1;
    try {
      // Overlapping pellet puffs are sized for first person and can fill the
      // entire close-up. Thin only the camera draw, never the underlying effect.
      if (spray) spray.opacity = opacity * (shot.spread.length ? 0.18 : 0.43);
      if (film) film.opacity = density * MathUtils.smoothstep(age, 0.012, 0.19) * (shot.spread.length ? 0.39 : 0.56);
      if (entry && exit) {
        const depth = shot.impact?.exitDepth ?? 0;
        entry.set(shot.point.x, shot.point.y, shot.point.z, age);
        exit.set(shot.dir.x * depth, shot.dir.y * depth, shot.dir.z * depth, shot.impact?.exitAge ?? 0);
      }
      render.post.bulletDrift = cam.drift * (this.stretch ? STRETCH : 1);
      for (const part of this.traces) this.hide(part);
      if (flying) {
        for (const part of this.hideUntilHit) this.hide(part);
        if (shot.pose) {
          this.hide(shot.pose.original);
          render.scene.add(shot.pose.copy);
        }
      }
      if (surface) {
        surface.reveal.age = age;
        surface.char.impactReveal = surface.reveal;
      }
      if (model) render.scene.add(model);
      if (fragments) render.scene.add(fragments);
      if (burst) render.scene.add(burst);
      viewScene.visible = false;
      camera.position.copy(cam.eye);
      camera.lookAt(cam.look);
      camera.fov = cam.fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      render.render();
    } finally {
      if (surface) surface.char.impactReveal = undefined;
      fragments?.removeFromParent();
      if (entry) entry.w = -1;
      if (film) film.opacity = density;
      render.post.bulletDrift = drift;
      if (spray) spray.opacity = opacity;
      for (const part of this.hidden) part.visible = true;
      this.hidden.length = 0;
      shot.pose?.copy.removeFromParent();
      burst?.removeFromParent();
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

  private hide(part: Object3D): void {
    if (!part.visible) return;
    this.hidden.push(part);
    part.visible = false;
  }

  private cancel(): void {
    this.discardPending();
    this.buffered = false;
    this.pose?.copy.geometry.dispose();
    this.pose = undefined;
    this.live?.shot.pose?.copy.geometry.dispose();
    this.spray = this.film = undefined;
    this.hideUntilHit.length = 0;
    this.traces.length = 0;
    this.stretch = false;
    this.followUps.length = 0;
    this.volley = undefined;
    this.clearFrame = this.encounter = -1;
    if (!this.live) return;
    this.sound.cancel();
    this.live = null;
    this.ctx.time.popScale(SCALE);
    this.ctx.time.popScale(HANDS);
    if (this.hud) this.hud.style.visibility = this.visibility;
    this.hud = null;
  }
}
