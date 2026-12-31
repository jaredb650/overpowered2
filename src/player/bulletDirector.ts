import { MathUtils, Mesh, Quaternion, Vector3, type Material, type Object3D } from 'three';
import type { CharacterInstance, Ctx, DamageInfo, ImpactSurface } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { classifyError } from '../core/errors';
import { recordError } from '../core/diagnostics';
import { threatensPlayer, underThreat } from '../enemies/bulletThreat';
import { messBudget } from '../gore/mess';
import type { WeaponDef } from '../weapons/data';
import type { SeekerFlight } from '../weapons/seeker';
import { SeekerCam } from './seekerCam';
import { ImpactReveal } from '../characters/anatomy/impactReveal';
import { BulletImpact } from './bulletImpact';
import { BulletPose } from './bulletPose';
import type { ShotWear } from '../world/objects';
import { BulletSound } from './bulletSound';
import { BulletCam, ENTRY, STRETCH, type WallSpan } from './bulletCam';
import type { RoundFinish } from './bulletVisual';
import { models, shapeOf, ShotVisual, type FollowUp, type PelletRay, type ProjectileShape, type Shape } from './shotVisual';

const SCALE = 'bulletCam';
const HANDS = 'bulletCamHands';
/** The world while the camera rides a seeking dart. */
const GUIDED_SCALE = 0.05;

/** A wall the round went through, with what the shot already did to it so the replay can hold that back. */
interface WallPass extends WallSpan {
  surface: ImpactSurface;
  scale: number;
  /** The last mark in the world before the round struck, and before it came out. */
  before: number;
  between: number;
  /** The shot's own dust and chips (`fx.beginWallCapture`). */
  tag: number;
  /** Plaster and tile it knocked off the near face and the far one. */
  near: ShotWear;
  far: ShotWear;
  /** The size of the charge that went off where it came out, 0 for a plain round. */
  blast: number;
}

const wear = (from?: ShotWear): ShotWear => ({ cells: from?.cells.slice() ?? [], pieces: from?.pieces.slice() ?? [] });

const passOf = (from?: WallPass): WallPass => ({
  entry: new Vector3(), normal: new Vector3(), exit: new Vector3(), exitNormal: new Vector3(),
  surface: 'concrete', scale: 1, before: 0, between: 0, tag: 0, blast: 0,  ...(from && { ...from, entry: from.entry.clone(), normal: from.normal.clone(), exit: from.exit.clone(), exitNormal: from.exitNormal.clone() }),
  near: wear(from?.near), far: wear(from?.far),
});

/** A kill off the round's own line is a fragment's or a hop's, and has no flight to show. */
const OFF_LINE = 0.25;
/** Seconds a charge lights the room it comes out into. */
const FLASH = 0.14;

interface Finish {
  wall?: WallPass;
  pose: BulletPose;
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
  private readonly poses = new Map<number, BulletPose | null>();
  private buffered = false;
  /** A seeking dart the camera is riding (weapons/seeker.ts), and the lens on it. */
  private guided: { flight: SeekerFlight; cam: SeekerCam; finish?: RoundFinish } | null = null;
  private readonly followUps: FollowUp[] = [];
  private readonly offset = new Vector3();
  private readonly hideUntilHit: Object3D[] = [];
  private readonly hidden: Object3D[] = [];
  private readonly origin = new Vector3();
  private readonly rays: (PelletRay & { hits: Map<number, BulletImpact>; walls: number; wall: WallPass })[] = [];
  private readonly wallParts: Object3D[] = [];
  private readonly surfaces = new Map<number, NonNullable<Finish['surface']>>();
  private readonly surfacePool: ImpactReveal[] = [];
  private contact?: BulletImpact;
  private readonly sound: BulletSound;
  private count = 0;
  private capturing = false;
  private readonly struck = { before: 0, tag: 0, near: wear() };
  private lethalIndex = -1;
  private encounter = -1;
  private clearFrame = -1;
  private blockedFrame = -1;
  private live: { shot: Finish; cam: BulletCam; seconds: number; stage: number } | null = null;
  private readonly visual = new ShotVisual();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly up = new Vector3();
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
      if (!def || d.source !== def.id || (d.throughWall && !this.wallTo(d.point)) || d.trick === 'bank'
        || (d.type !== 'bullet' && d.type !== 'pellet')) return;
      this.lethalIndex = this.count - 1;
      this.record(shapeOf(def), this.origin, d.point, d.dir, enemy, this.finish);
      if (d.throughWall && this.pending) this.pending.wall = passOf(this.wallTo(d.point)!);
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

  /** Called before any plate mark, wound or flinch. Several pellets can
   * damage different bodies before we know which one the camera will follow. */
  beforeHit(enemy: EnemyInstance, hit: DamageInfo): void {
    if (this.live || (hit.type !== 'bullet' && hit.type !== 'pellet')) return;
    if (!this.volley) this.clearPoses(); // independent shell or stake
    if (this.poses.has(enemy.uid) || !this.eligible() || enemy.isBoss || enemy.machine) return;
    // Never recapture a damaged body mid-volley if a later pellet clears a threat.
    this.poses.set(enemy.uid, null);
    if ((hit.throughWall && !this.wallTo(hit.point)) || hit.trick === 'bank' || underThreat(this.ctx, enemy)) return;
    try {
      this.poses.set(enemy.uid, new BulletPose(enemy.char, threatensPlayer(this.ctx, enemy), this.ctx.render.decals?.markSequence));
    } catch (error) {
      recordError(classifyError(error), { stage: 'bullet-camera-pose', error });
    }
  }

  /** Whether a dart that takes these men leaves nobody else in the fight, so there is time to watch it. */
  guideable(men: readonly (EnemyInstance | null)[], count: number): boolean {
    if (this.live || this.guided || !this.eligible()) return false;
    for (let i = 0; i < count; i++) if (!men[i] || men[i]!.isBoss || men[i]!.machine) return false;
    let engaged = this.ctx.enemies.remaining <= count;
    for (const e of this.ctx.enemies.alive) {
      if (!threatensPlayer(this.ctx, e)) continue;
      if (!men.includes(e)) return false;
      engaged = true;
    }
    return engaged;
  }

  /**
   * Ride a seeking dart. Unlike a replay nothing has happened yet: the world all but stops, the dart flies at the camera's pace, and each man
   * is struck, for real, when it gets to him.
   */
  guide(flight: SeekerFlight): void {
    this.discardPending();
    const finish = this.finish;
    this.clearPoses();
    this.volley = undefined;
    const c = this.ctx;
    this.guided = { flight, finish, cam: new SeekerCam(flight, (a, b) => !c.physics.sweepCapsule(a, 0.12, 0, this.offset.subVectors(b, a))) };
    this.hud = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('#ui .hud') : null;
    if (this.hud) {
      this.visibility = this.hud.style.visibility;
      this.hud.style.visibility = 'hidden';
    }
    c.time.pushScale(SCALE, GUIDED_SCALE, 0, 0);
    c.time.pushScale(HANDS, GUIDED_SCALE, 0, 0, true);
    this.sound.ride();
  }

  /** One frame of the ride. The world runs on, very slowly, so what the dart does to them is seen. */
  private ride(): boolean {
    const g = this.guided!;
    const c = this.ctx;
    const { input } = c;
    if (!this.eligible() || input.pressed('fire') || input.pressed('jump') || input.pressed('dash') || input.pressed('reload')) {
      this.endRide();
      return false;
    }
    input.consumeLook();
    const met = g.flight.met;
    const more = g.cam.advance(c.time.realDt);
    if (g.flight.met > met) this.sound.pop(g.flight.met);
    if (!more) {
      this.endRide();
      return false;
    }
    // The last one down: let them fall.
    const scale = g.cam.worldScale();
    c.time.pushScale(SCALE, scale, 0, 0);
    c.time.pushScale(HANDS, scale, 0, 0, true);
    return false;
  }

  private endRide(): void {
    const g = this.guided;
    if (!g) return;
    this.guided = null;
    g.flight.finish();
    g.flight.drop();
    this.sound.cancel();
    this.ctx.time.popScale(SCALE);
    this.ctx.time.popScale(HANDS);
    if (this.hud) this.hud.style.visibility = this.visibility;
    this.hud = null;
  }

  private drawRide(): void {
    const { cam, flight, finish } = this.guided!;
    const { render } = this.ctx;
    const { camera, viewScene } = render;
    const fov = camera.fov;
    const visible = viewScene.visible;
    this.position.copy(camera.position);
    this.rotation.copy(camera.quaternion);
    this.up.copy(camera.up);
    const dart = cam.flying ? this.visual.solo('sabot', flight.at, flight.way, cam.seconds, finish) : null;
    try {
      if (dart) render.scene.add(dart);
      viewScene.visible = false;
      camera.up.copy(cam.up);
      camera.position.copy(cam.eye);
      camera.lookAt(cam.look);
      camera.fov = cam.fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      render.render();
    } finally {
      dart?.removeFromParent();
      viewScene.visible = visible;
      camera.up.copy(this.up);
      camera.position.copy(this.position);
      camera.quaternion.copy(this.rotation);
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    }
  }

  private clearPoses(): void {
    for (const pose of this.poses.values()) pose?.dispose();
    this.poses.clear();
  }

  private discardPending(): void {
    this.pending?.pose.dispose();
    this.pending = null;
  }

  /** Hand one fresh press during flight to the same buffer as a normal click. */
  takePress(): boolean {
    if (!this.buffered || !this.live || this.live.seconds < this.live.cam.contact) return false;
    this.buffered = false;
    return true;
  }

  /** The round struck a wall it has the budget for. Everything it throws and marks from here is the wall's. */
  wallHit(source: string): void {
    const ray = this.rays[this.count - 1];
    if (this.live || this.volley?.id !== source || !ray) return;
    const { fx, render } = this.ctx;
    this.struck.before = render.decals?.markSequence ?? 0;
    this.struck.tag = fx?.beginWallCapture?.() ?? 0;
    this.ctx.world?.objects?.noteWear?.(this.struck.near);
    this.capturing = true;
  }

  /** It is going through. Called between the marks on the near face and those on the far one. */
  wallPass(entry: Vector3, normal: Vector3, exit: Vector3, exitNormal: Vector3, surface: ImpactSurface, scale: number): void {
    if (!this.capturing) return;
    const ray = this.rays[this.count - 1];
    // It can go on through the body and into the next wall. Only the first is on the way to anyone the camera follows.
    const objects = this.ctx.world?.objects;
    if (ray.walls++) { objects?.noteWear?.(null); return; }
    const { wall } = ray;
    wall.before = this.struck.before;
    wall.tag = this.struck.tag;
    const spare = wall.near;
    wall.near = this.struck.near;
    this.struck.near = spare;
    objects?.noteWear?.(wall.far);
    wall.entry.copy(entry);
    wall.normal.copy(normal);
    wall.exit.copy(exit);
    wall.exitNormal.copy(exitNormal);
    wall.surface = surface;
    wall.scale = scale;
    wall.between = this.ctx.render.decals?.markSequence ?? 0;
  }

  /** What the round breaks off as it leaves is thrown once it has stopped. It belongs to the same wall. */
  wallFragments(): void {
    const ray = this.rays[this.count - 1];
    if (this.live || !this.volley || !ray?.walls || !ray.wall.tag) return;
    this.ctx.fx?.beginWallCapture?.(ray.wall.tag);
    this.capturing = true;
  }

  /** A shell with a charge in it goes off as it comes out of the wall. */
  wallBlast(at: Vector3, scale: number): void {
    const wall = this.pending?.wall;
    if (this.live || !this.volley || !wall?.tag || wall.tag !== this.rays[this.count - 1]?.wall.tag || wall.exit.distanceTo(at) > 0.5) return;
    wall.blast = scale;
    this.ctx.fx?.beginWallCapture?.(wall.tag);
    this.capturing = true;
  }

  wallDone(): void {
    if (!this.capturing) return;
    this.capturing = false;
    this.ctx.fx?.endWallCapture?.();
    this.ctx.world?.objects?.noteWear?.(null);
  }

  /** The one wall between the muzzle and `point`, if the round in flight went straight there. Two walls stay in first person. */
  private wallTo(point: Vector3): WallPass | null {
    const ray = this.rays[this.count - 1];
    if (!this.volley || !ray || ray.walls !== 1) return null;
    const along = this.offset.subVectors(point, ray.origin).dot(ray.dir);
    if (along <= ray.wall.exit.distanceTo(ray.origin)) return null;
    return this.offset.addScaledVector(ray.dir, -along).lengthSq() < OFF_LINE * OFF_LINE ? ray.wall : null;
  }

  beginVolley(def: WeaponDef, start: Vector3, raufoss = def.raufoss): void {
    this.clearPoses();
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
      origin: new Vector3(), dir: new Vector3(), stop: Infinity, hits: new Map<number, BulletImpact>(), walls: 0, wall: passOf(),
    };
    ray.hits.clear();
    ray.walls = 0;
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
    if (shot?.pose.original !== root) return;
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
    this.clearPoses();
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
    const pose = this.poses.get(enemy.uid);
    this.poses.delete(enemy.uid);
    // A missing snapshot must never show a resolved corpse during flight.
    if (!pose) return;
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
    this.clearPoses();
    // React immediately if reinforcements arrive or a distant guard acquires
    // the player during the reaction. The game is frozen during the approach.
    if (this.live && underThreat(this.ctx)) this.cancel();
    const shot = this.pending;
    if (!shot) return;
    const c = this.ctx;
    if (!this.eligible() || c.time.frame - shot.frame > 1) { this.discardPending(); return; }
    const clear = this.clearFrame === c.time.frame;
    const mission = c.campaign?.active && (c.enemies.remaining === 0 || this.encounter === shot.uid);
    if (!clear && !mission && !shot.pose.engaged) return;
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
      shot.impact?.exitDepth, shot.wall);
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
      if (part.userData.detachedFrame === shot.frame || /^fx\.(blood|bloodHose|puffs|streaks|flashes|chips|hose|smoke|shock|shimmer|shockwall)(\.|$)/.test(part.name)) this.hideUntilHit.push(part);
    }
    if (shot.wall) this.stageWall(shot.wall, shot, cam);
    c.render.decals?.replayMarks?.(shot.wall ? shot.wall.before : shot.pose.marks);
    c.gore?.chunks?.replayChunks(shot.frame);
    this.live = { shot, cam, seconds: 0, stage: 0 };
    this.hud = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('#ui .hud') : null;
    if (this.hud) {
      this.visibility = this.hud.style.visibility;
      this.hud.style.visibility = 'hidden';
    }
    c.time.pushScale(SCALE, 0, 0, 0, true);
    this.sound.start();
  }

  /** Take back the dust the shot itself threw off the wall and book it again for when the camera's round gets there. */
  private stageWall(wall: WallPass, shot: Finish, cam: BulletCam): void {
    const { fx, render } = this.ctx;
    const objects = this.ctx.world?.objects;
    // The far side first. On a thin wall both can touch the same cells.
    objects?.showWear?.(wall.far, true);
    objects?.showWear?.(wall.near, true);
    fx?.dropWallCapture?.(wall.tag);
    // A heavy round lights the far face as it leaves. On the frozen clock that would burn there before it has come through.
    render.lights?.quench?.(wall.exit, 0.6);
    // Fired this close, the muzzle flash would stand on the near face too.
    if (wall.entry.distanceTo(shot.start) < 5) render.lights?.quench?.(shot.start, 2.5);
    const film = fx?.film;
    if (film) {
      film.start([cam.enter, cam.burst]);
      film.shatter(cam.enter, wall.tag);
      film.burst(cam.enter, wall.entry, wall.normal, shot.dir, wall.surface, wall.scale, 'entry', cam.sample(cam.enter).eye);
      film.burst(cam.burst, wall.exit, wall.exitNormal, shot.dir, wall.surface, wall.scale, 'exit', cam.sample(cam.burst).eye);
      if (wall.blast) film.blast(cam.burst, wall.exit, wall.exitNormal, wall.blast);
      cam.sample(0);
    }
    // The cracks of a pane this shot holed.
    if (wall.surface === 'glass') render.scene.traverse(part => { if (part.userData.wallFrame === shot.frame) this.wallParts.push(part); });
  }

  private wallAsIs(wall?: WallPass): void {
    const objects = wall && this.ctx.world?.objects;
    objects?.showWear?.(wall!.near, false);
    objects?.showWear?.(wall!.far, false);
  }

  /** Marks come up as the round makes them: the near face, then the far one, then the body. */
  private showWall(live: NonNullable<BulletDirector['live']>): void {
    const { cam, shot: { wall, pose }, seconds } = live;
    if (!wall) return;
    const stage = seconds >= cam.burst + FLASH ? 3 : seconds >= cam.burst ? 2 : seconds >= cam.enter ? 1 : 0;
    if (stage === live.stage) return;
    const { lights } = this.ctx.render;
    // The world's clock is stopped, so a flash has to be put out by hand.
    if (wall.blast && stage === 2) lights.flash(this.offset.copy(wall.exit).addScaledVector(wall.exitNormal, 0.35), 0xffb066, 5 * wall.blast, 7, 0.2);
    if (wall.blast && stage === 3) lights.quench?.(wall.exit, 0.8);
    const shown = live.stage;
    live.stage = stage;
    if (shown >= 2) return;
    this.wallParts.length = 0;
    this.ctx.render.decals?.replayMarks?.(stage >= 2 ? pose.marks : wall.between);
    // The loose pieces hang still until the world moves again, so they wait for the strike.
    const objects = this.ctx.world?.objects;
    objects?.showWear?.(wall.near, false, false);
    if (stage >= 2) objects?.showWear?.(wall.far, false, false);
  }

  /** Hold the resolved frame during the flyby. On impact, run the real player and
   * weapon clocks together: held auto, release and a fresh burst all use normal cadence. */
  advance(): boolean {
    if (this.guided) return this.ride();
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
    this.sound.advance(live.seconds, live.cam.cut, live.cam.contact, live.shot.impact, live.shot.mixedPlate, live.shot.wall && live.cam, live.shot.wall?.surface, live.shot.wall?.blast);
    if (live.seconds < live.cam.contact) {
      this.showWall(live);
      c.input.consumeLook();
      return true;
    }
    if (flying) {
      c.render.decals?.replayMarks?.();
      c.gore?.chunks?.replayChunks();
      this.wallAsIs(live.shot.wall);
    }
    // Scale both clocks together when stretching so holding the key grants no extra shots.
    const world = live.cam.reactionScale(live.seconds);
    c.time.pushScale(HANDS, Math.max(0.23, world) * rate, 0, 0, true);
    c.time.pushScale(SCALE, world * rate, 0, 0);
    return false;
  }

  /** Borrow the lens for one draw. The next weapon ray always sees the player's camera. */
  draw(): boolean {
    if (this.guided) {
      this.drawRide();
      return true;
    }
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
    const dust = shot.wall && this.ctx.fx?.film;
    dust?.show(seconds);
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
        for (const part of this.wallParts) this.hide(part);
        this.hide(shot.pose.original);
        render.scene.add(shot.pose.copy);
      }
      if (surface) {
        surface.reveal.age = age;
        surface.char.impactReveal = surface.reveal;
      }
      if (model) render.scene.add(model);
      if (fragments) render.scene.add(fragments);
      if (burst) render.scene.add(burst);
      if (dust) render.scene.add(dust.root);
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
      shot.pose.remove();
      burst?.removeFromParent();
      dust?.root.removeFromParent();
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
    this.endRide();
    this.discardPending();
    this.buffered = false;
    this.clearPoses();
    this.live?.shot.pose.dispose();
    this.spray = this.film = undefined;
    this.hideUntilHit.length = 0;
    this.wallParts.length = 0;
    this.traces.length = 0;
    this.stretch = false;
    this.followUps.length = 0;
    this.volley = undefined;
    this.clearFrame = this.encounter = -1;
    if (!this.live) return;
    this.ctx.render.decals?.replayMarks?.();
    this.ctx.gore?.chunks?.replayChunks();
    this.sound.cancel();
    if (this.live.shot.wall) this.ctx.fx?.film?.clear();
    if (this.live.seconds < this.live.cam.contact) this.wallAsIs(this.live.shot.wall);
    this.live = null;
    this.ctx.time.popScale(SCALE);
    this.ctx.time.popScale(HANDS);
    if (this.hud) this.hud.style.visibility = this.visibility;
    this.hud = null;
  }
}
