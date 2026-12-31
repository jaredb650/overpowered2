import * as THREE from 'three';
import { SeededRandom } from '../core/math';
import { CG, type Ctx, type GlassRegion, type RayHit, type SurfaceKind } from '../core/contracts';
import { buildPuffAtlas } from './gpu/atlas';
import type { InstanceRing } from './gpu/ring';
import { ArcLayer } from './layers/arcs';
import { BloodLayer, type BloodWall } from './layers/blood';
import { ChipLayer, type ChipShape } from './layers/chips';
import { GlassLayer } from './layers/glass';
import { FireVolumeLayer } from './layers/fireVolume';
import { PaperLayer } from './layers/paper';
import { FlashLayer } from './layers/flashes';
import { BLOOD_HOSE, HoseLayer } from './layers/hose';
import { LensLayer } from './layers/lens';
import { LineLayer } from './layers/lines';
import { PuffLayer } from './layers/puffs';
import { RingLayer } from './layers/rings';
import { hot, makeUniforms, ORDER, type FxUniforms } from './layers/shared';
import { ShimmerLayer } from './layers/shimmer';
import { ShockLayer } from './layers/shock';
import { ShockWallLayer } from './layers/shockwall';
import { SlashLayer } from './layers/slashes';
import { SmokeLayer } from './layers/smoke';
import { StreakLayer } from './layers/streaks';
import { VaporLayer } from './layers/vapor';
import { FlurryStainBudget } from './flurryStains';
import { ImpactHistory } from './impactHistory';
import { HazeBudget } from './recipes/air';
import { ViewFlashes } from './recipes/viewFlashes';
import { StainQueue } from './stains';
import { Splashback } from './splashback';
import { LiquidSheets } from './liquid';
import { FallLayer } from './layers/falls';
import { GlobLayer } from './layers/globs';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';
import { Gore6 } from '../core/gore6';
import { ContactVisibility } from './contactVisibility';

/**
 * One frame of pre-roll. The first game's particles got a physics step before their first render, so
 * frame one is already an open burst with every piece at full size, instead of a dot at the origin.
 */
const PRE_ROLL = 1 / 60;

const NO_FLOOR = -1e6;
const FLOOR_SEARCH = 60;
/** Past this a jet has lost its pressure, so it can only fall short of a wall. */
const WALL_SEARCH = 6;

const EVENT_CAP = 256;

/** A casing that has yet to land. Its whole arc is known at emission, so the sound can be booked. */
interface Tinkle {
  at: number;
  live: boolean;
  x: number;
  y: number;
  z: number;
  /** Packed casing kind and strength, see Fx.onTinkle. */
  value: number;
}

/** Everything a recipe needs: the layers plus clock and floor helpers. */
export class FxCore {
  /** Simultaneous secondary blasts share a detail budget. The first always has its full silhouette. */
  private blastLoad = 0;
  private glassShards = 0;
  takeGlassShards(count: number): number {
    const n = Math.min(count, 240 - this.glassShards);
    this.glassShards += n;
    return n;
  }

  blastDetail(radius: number): number {
    const detail = Math.max(0.32, 1 / (1 + this.blastLoad));
    this.blastLoad += Math.min(0.68, radius * radius * 0.0035);
    return detail;
  }

  readonly impacts = new ImpactHistory(24);
  readonly hazes = new HazeBudget();
  readonly slugImpacts = new ImpactHistory(8);
  readonly augerImpacts = new ImpactHistory(8);
  readonly uniforms: FxUniforms;
  readonly contacts?: ContactVisibility;
  readonly chips: ChipLayer;
  readonly glass: GlassLayer;
  readonly paper: PaperLayer;
  readonly blood: BloodLayer;
  readonly crowns = new SeededRandom();
  readonly stains = new StainQueue();
  readonly splashback: Splashback;
  readonly streaks: StreakLayer;
  readonly smoke: SmokeLayer;
  /** The heavy missile's own smoke: the props its wave breaks fill the shared ring and would push the blast out of it. */
  readonly heavySmoke: SmokeLayer;
  readonly puffs: PuffLayer;
  /** Ray-marched fireballs (the Guided Heavy Missile). Empty until the first Frame that carries one. */
  readonly fire: FireVolumeLayer;
  readonly flashes: FlashLayer;
  /** On the player clock, so a gun fired in SLOWMO still flashes for one or two real frames. */
  readonly muzzle: FlashLayer;
  /** Same, but drawn with the weapon in the view scene so the viewmodel cannot hide it. */
  readonly viewFlashes = new ViewFlashes();
  readonly muzzleView: FlashLayer | null;
  /** Fiery expanding muzzle rings on the player clock, world space and view space (Hyper Mag). */
  readonly muzzleRings: RingLayer;
  readonly muzzleRingsView: RingLayer | null;
  readonly trailRings: RingLayer;
  readonly waves: RingLayer;
  /** Real-time air rings (kickBurst ring during 0.01x flying-knee slow-mo). */
  readonly realWaves: RingLayer;
  readonly shock: ShockLayer;
  readonly lines: LineLayer;
  /** Real-time luminous streaks/afterimages (e.g. Knee Flurry blink during 0.01x slow-mo). */
  readonly realLines: LineLayer;
  /** The torn air behind a very fast round (recipes/supersonic.ts). */
  readonly vapor: VaporLayer;
  readonly arcs: ArcLayer;
  readonly slashes: SlashLayer;
  /** Real-time sword crescents during 0.01x Knee Flurry so fast swings fade cleanly instead of stacking at release. */
  readonly realSlashes: SlashLayer;
  readonly lens: LensLayer | null;
  /** Active Knee Flurry shared floor-stain budget across path streaks, airborne drops, and piece landings. */
  flurryStains: FlurryStainBudget | null = null;
  readonly shimmer: ShimmerLayer;
  /** Real-time screen-space refraction (flying-knee slow-mo impact hoop on wall time while world is at 0.01x). */
  readonly realShimmer: ShimmerLayer;
  /** The travelling walls of pressure waves (a thermobaric rocket, a fuel-air bomb). */
  readonly walls: ShockWallLayer;
  /** Real-time shockwave walls (flying knee boom): expand on wall time even while world time is frozen at 0.01x. */
  readonly realWalls: ShockWallLayer;
  readonly hose: HoseLayer;
  /** Gore's arterial spurts: the same rope in blood, every strand of them in one chain. */
  readonly bloodHose: HoseLayer;
  readonly liquid?: LiquidSheets;
  /** Heavy globs with a shape of their own (gore 14), and their own dice. */
  readonly globs: GlobLayer;
  readonly falls: FallLayer;
  readonly globRandom = new SeededRandom();

  /** Colours the layers use on every shock or ring, kept here so recipes do not build one. */
  readonly shockColor = hot(0xdfeeff, 0.22);
  readonly ringColor = hot(0xffd29b, 0.62);
  readonly waveColor = hot(0xdfeeff, 2.2);
  readonly vaporRingOuter = hot(0xbdd3de, 0.73);
  readonly vaporRingInner = hot(0xffc783, 0.96);

  /** Sub-frame remainder of the flame stream, so the emission rate is independent of frame rate. */
  flameAccum = 0;

  private readonly down = new THREE.Vector3(0, -1, 0);
  private readonly probe = new THREE.Vector3();
  private readonly along = new THREE.Vector3();
  private readonly hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
  private readonly wall: BloodWall = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
  private warmed = false;
  /**
   * Blood flies through hit-stop. Everything else freezes for those two or three frames, and a spurt that
   * starts, stops dead and starts again is exactly what a dropped frame looks like. Slow-mo still applies.
   */
  bloodNow = 0;
  /** Real wall time for unscaled FX layers (e.g. flying-knee boom shockwave during 0.01x slow-mo). */
  realNow = 0;
  private epoch = 0;
  private playerEpoch = 0;
  private readonly events: Tinkle[] = [];
  private eventHead = 0;
  private booked = 0;
  private nextImpactTag = 1;
  private activeImpactTag = 0;

  readonly atlas: THREE.Texture;

  constructor(readonly ctx: Ctx) {
    const { scene, viewScene, materials } = ctx.render;
    for (let i = 0; i < EVENT_CAP; i++) this.events.push({ at: 0, live: false, x: 0, y: 0, z: 0, value: 0 });
    const u = (this.uniforms = makeUniforms());
    const atlas = this.atlas = buildPuffAtlas();
    if (Gore6.contact && DevFlags.compression && ctx.render.beforeDraw) {
      const contacts = this.contacts = new ContactVisibility(u);
      ctx.render.beforeDraw.add(() => {
        if (!contacts.active) return;
        const r = ctx.render;
        const { width, height } = r.dynamicResolution?.scale === 1 ? r.renderer.domElement : r.renderSize?.() ?? r.renderer.domElement;
        contacts.project(r.camera, width, height, this.bloodNow);
      });
    }

    this.chips = new ChipLayer(scene, u, ctx);
    this.glass = new GlassLayer(scene, u);
    this.paper = new PaperLayer(scene, u, ctx.render.materials);
    this.blood = new BloodLayer(scene, { ...u, uTime: u.uTimeBlood }, materials);
    this.globs = new GlobLayer(scene, { ...u, uTime: u.uTimeBlood }, materials);
    this.falls = new FallLayer(scene, { ...u, uTime: u.uTimeBlood }, materials);
    this.splashback = new Splashback(ctx.render, this.blood);
    this.streaks = new StreakLayer(scene, u);
    this.smoke = new SmokeLayer(scene, u, atlas);
    this.heavySmoke = new SmokeLayer(scene, u, atlas);
    this.puffs = new PuffLayer(scene, u, atlas);
    this.fire = new FireVolumeLayer(ctx, u);
    this.flashes = new FlashLayer(scene, u, 256, 'fx.flashes');
    const playerClock = { ...u, uTime: u.uTimePlayer };
    // Simultaneous remote bursts share the world ring. A ported cannon can use 17 records.
    this.muzzle = new FlashLayer(scene, playerClock, 384, 'fx.muzzle', atlas);
    this.muzzleRings = new RingLayer(scene, playerClock, 48, 32, 'fx.muzzleRings');
    this.trailRings = new RingLayer(scene, u, 16, 512, 'fx.trailRings');
    this.waves = new RingLayer(scene, u, 48, 96, 'fx.waves');
    this.realWaves = new RingLayer(scene, { ...u, uTime: u.uTimeReal }, 48, 8, 'fx.realWaves');
    this.shock = new ShockLayer(scene, u);
    this.lines = new LineLayer(scene, u, 1024);
    this.realLines = new LineLayer(scene, { ...u, uTime: u.uTimeReal }, 32);
    this.vapor = new VaporLayer(scene, u);
    this.arcs = new ArcLayer(scene, u);
    this.slashes = new SlashLayer(scene, u);
    this.realSlashes = new SlashLayer(scene, { ...u, uTime: u.uTimeReal }, 24);
    this.shimmer = new ShimmerLayer(scene, u);
    this.realShimmer = new ShimmerLayer(scene, { ...u, uTime: u.uTimeReal }, 4, 8, 'fx.realShimmer');
    this.walls = new ShockWallLayer(scene, u);
    this.realWalls = new ShockWallLayer(scene, { ...u, uTime: u.uTimeReal }, 6);
    this.hose = new HoseLayer(scene, u);
    if (Gore4.liquid && DevFlags.liquidSheets) this.liquid = new LiquidSheets(this);
    this.bloodHose = new HoseLayer(scene, { ...u, uTime: u.uTimeBlood }, BLOOD_HOSE, materials, this.liquid?.maxPairs);

    // A stubbed render has a proxy here. Only a real scene can hold objects.
    const hasView = viewScene instanceof THREE.Scene;
    this.muzzleView = hasView ? new FlashLayer(viewScene, playerClock, 64, 'fx.muzzleView', atlas) : null;
    this.muzzleRingsView = hasView ? new RingLayer(viewScene, playerClock, 48, 32, 'fx.muzzleRingsView') : null;
    this.lens = hasView ? new LensLayer(viewScene, atlas) : null;

    // The light bake compiles the scene before primeWarm inspects its programs. If depth
    // is ready, compile the variants that will actually draw on the first contact.
    const depth = ctx.render.depthTexture;
    if (Gore6.opening && DevFlags.warmContacts && depth) {
      this.bindDepth(depth);
      // Upload the shared puff atlas and its mipmaps once, before the first smoke draw.
      if (ctx.render.qualityLevel !== 0 && !ctx.render.dynamicResolution?.starved) ctx.render.renderer?.initTexture?.(atlas);
    }
  }

  private bindDepth(depth: THREE.DepthTexture): void {
    const u = this.uniforms;
    u.uDepth.value = depth;
    const image = depth.image as { width: number; height: number };
    u.uDepthRes.value.set(image.width, image.height);
    this.smoke.enableSoftDepth();
    this.heavySmoke.enableSoftDepth();
    this.puffs.enableSoftDepth();
    this.shimmer.enableSoftDepth();
    this.realShimmer.enableSoftDepth();
    this.walls.enableSoftDepth();
    this.realWalls.enableSoftDepth();
  }

  /** World-clock birth time for something spawned now, pre-rolled by one frame. */
  get birth(): number {
    return this.now - PRE_ROLL;
  }

  /** World time on the rebased clock the shaders see. */
  get now(): number {
    return this.ctx.time.elapsed - this.epoch;
  }

  get playerNow(): number {
    return this.ctx.time.playerElapsed - this.playerEpoch;
  }

  /** Books a casing hit `delay` seconds from now. The queue is fixed; a full queue drops the oldest. */
  bookTinkle(delay: number, x: number, y: number, z: number, value: number): void {
    const e = this.events[this.eventHead]!;
    if (!e.live) this.booked++;
    this.eventHead = (this.eventHead + 1) % EVENT_CAP;
    e.at = this.ctx.time.elapsed + delay;
    e.live = true;
    e.x = x;
    e.y = y;
    e.z = z;
    e.value = value;
  }

  /** Fast O(1) NavGraph floor lookup with physics raycast fallback. Everything in the burst lands on that height. */
  floorAt(x: number, y: number, z: number): number {
    const gh = this.ctx.world?.nav?.groundHeight?.(x, y, z);
    if (gh !== undefined && Number.isFinite(gh) && gh <= y + 0.25 && gh >= y - FLOOR_SEARCH) return gh;
    this.probe.set(x, y + 0.25, z);
    return this.ctx.physics.raycastInto(this.probe, this.down, FLOOR_SEARCH, CG.World, this.hit) ? this.hit.point.y : NO_FLOOR;
  }

  /** What the floor under a point is made of ('concrete' where there is none), for a burst that throws the ground up. One ray. */
  surfaceAt(x: number, y: number, z: number): SurfaceKind {
    this.probe.set(x, y + 0.25, z);
    return this.ctx.physics.raycastInto(this.probe, this.down, FLOOR_SEARCH, CG.World, this.hit) ? this.hit.surface : 'concrete';
  }

  /** The surface straight ahead of a jet, if it is a wall close enough to reach. One ray per burst. */
  wallAlong(x: number, y: number, z: number, dx: number, dy: number, dz: number): BloodWall | null {
    this.probe.set(x, y, z);
    this.along.set(dx, dy, dz);
    if (!this.ctx.physics.raycastInto(this.probe, this.along, WALL_SEARCH, CG.World, this.hit)) return null;
    const { point, normal } = this.hit;
    if (normal.y > 0.7) return null;
    const w = this.wall;
    w.x = point.x;
    w.y = point.y;
    w.z = point.z;
    w.nx = normal.x;
    w.ny = normal.y;
    w.nz = normal.z;
    return w;
  }

  /**
   * First use of a material stalls the frame twice over. three asks the browser about the program on its
   * first draw, and that question waits for the whole GPU queue to drain, even for a program linked long
   * ago. Then the driver builds a pipeline for that exact blend and target. Left alone this lands on the
   * first blood of a run and every new kind of blood after it, 70 to 300 ms each. So the questions all get
   * asked now, for every program the renderer has, and every layer draws once, empty.
   */
  /** Primes soft-depth defines and empty ring warm-ups during load so FX shaders compile off the main thread. */
  primeWarm(): void {
    if (this.warmed) return;
    const depth = this.ctx.render.depthTexture;
    if (!depth) return;
    this.bindDepth(depth);
    this.warm();
  }

  private warm(): void {
    this.warmed = true;
    for (const program of this.ctx.render.renderer.info.programs ?? []) {
      program.getUniforms();
      program.getAttributes();
    }
    for (const k in this.chips.rings) this.chips.rings[k as ChipShape].warm();
    this.glass.ring.warm();
    this.paper.ring.warm();
    this.blood.ring.warm();
    this.globs.ring.warm();
    this.falls.ring.warm();
    this.streaks.ring.warm();
    this.smoke.ring.warm();
    this.heavySmoke.ring.warm();
    this.puffs.ring.warm();
    this.flashes.ring.warm();
    this.muzzle.ring.warm();
    this.muzzleView?.ring.warm();
    this.muzzleRings.ring.warm();
    this.muzzleRingsView?.ring.warm();
    this.trailRings.ring.warm();
    this.waves.ring.warm();
    this.realWaves.ring.warm();
    this.shock.ring.warm();
    this.lines.ring.warm();
    this.realLines.ring.warm();
    this.vapor.ring.warm();
    this.arcs.ring.warm();
    this.slashes.ring.warm();
    this.realSlashes.ring.warm();
    this.shimmer.warm();
    this.realShimmer.warm();
    this.walls.ring.warm();
    this.realWalls.ring.warm();
    this.hose.warm();
    this.bloodHose.warm();
    this.lens?.warm();
    // A decal of no size: there is nothing to see, but the pass and its program run.
    this.ctx.render.decals.add('blood', this.probe.set(0, -1e4, 0), this.down, 0);
  }

  syncFrame(): void {
    this.blastLoad = this.glassShards = 0;
    const now = this.now;
    const u = this.uniforms;
    u.uTime.value = now;
    u.uTimePlayer.value = this.playerNow;
    const { paused, realDt, slowmo } = this.ctx.time;
    if (!paused) {
      this.bloodNow += realDt * slowmo;
      this.realNow += realDt;
    }
    u.uTimeBlood.value = this.bloodNow;
    u.uTimeReal.value = this.realNow;

    const r = this.ctx.render;
    const cam = r.camera;
    const canvas = r.renderer.domElement;
    const h = canvas.height || 720;
    const w = canvas.width || 1280;
    u.uRes.value.set(w, h);
    u.uPixelWorld.value = 2 / (h * (cam.projectionMatrix.elements[5] ?? 1));
    u.uNearFar.value.set(cam.near, cam.far);

    const depth = r.depthTexture;
    if (depth) this.bindDepth(depth);

    this.chips.sync(now);
    this.glass.ring.sync(now);
    this.paper.sync(now);
    this.liquid?.sync(this.bloodNow);
    this.blood.sync(this.bloodNow);
    this.globs.ring.sync(this.bloodNow);
    this.falls.ring.sync(this.bloodNow);
    this.streaks.sync(now);
    this.smoke.sync(now);
    this.heavySmoke.sync(now);
    this.puffs.sync(now);
    this.fire.sync(now);
    this.flashes.sync(now);
    this.trailRings.sync(now);
    this.waves.sync(now);
    this.realWaves.sync(this.realNow);
    this.shock.sync(now);
    this.lines.sync(now);
    this.realLines.sync(this.realNow);
    this.vapor.sync(now);
    this.arcs.sync(now);
    this.slashes.sync(now);
    this.realSlashes.sync(this.realNow);
    this.shimmer.sync(now, cam);
    this.realShimmer.sync(this.realNow, cam);
    this.walls.sync(now);
    this.realWalls.sync(this.realNow);
    this.hose.sync();
    this.bloodHose.sync();
    const pn = u.uTimePlayer.value;
    this.muzzle.sync(pn);
    this.viewFlashes.update(this);
    this.muzzleView?.sync(pn);
    this.muzzleRings.sync(pn);
    this.muzzleRingsView?.sync(pn);
    this.lens?.sync(this.ctx.time.realDt, w / h);
    // After the syncs, or they would hide the empty rings again before anything draws them.
    if (depth && !this.warmed) this.warm();
  }

  /** Fires every booked hit that came due this frame. */
  runTinkles(handler: (x: number, y: number, z: number, value: number) => void): void {
    if (this.booked === 0) return;
    const now = this.ctx.time.elapsed;
    for (let i = 0; i < EVENT_CAP; i++) {
      const e = this.events[i]!;
      if (e.live && now >= e.at) {
        e.live = false;
        this.booked--;
        handler(e.x, e.y, e.z, e.value);
      }
    }
  }

  /** Starts a fresh shared floor-stain budget for one Knee Flurry release. */
  beginFlurryStains(origin: THREE.Vector3, pieceCount: number): FlurryStainBudget {
    const budget = new FlurryStainBudget(origin.x, origin.z, pieceCount);
    this.flurryStains = budget;
    return budget;
  }

  /** Puts down every stain whose drop arrived this frame. */
  runStains(): void {
    const respond = DevFlags.splashback && !this.activeImpactTag ? this.splashback.land : undefined;
    this.stains.run(this.bloodNow, this.ctx.render.decals, respond, this.liquid?.runoff.land);
  }

  /** Starts tagging newly allocated impact particles (blood, smoke, puffs, streaks, chips) for surgical despawn. */
  beginImpactCapture(): number {
    const tag = this.nextImpactTag++;
    if (this.nextImpactTag >= 0x7fffffff) this.nextImpactTag = 1;
    this.activeImpactTag = tag;
    this.setImpactTag(tag);
    return tag;
  }

  /** Stops tagging new allocations for `tag`. Always pair with `beginImpactCapture` (e.g. in `finally`). */
  endImpactCapture(tag: number): void {
    if (this.activeImpactTag !== tag) return;
    this.activeImpactTag = 0;
    this.setImpactTag(0);
  }

  /** Immediately kills every particle tagged with `tag`, leaving decals/stains, real-time shock rings, and untagged FX untouched. */
  despawnImpactCapture(tag: number): number {
    if (tag <= 0) return 0;
    let killed = 0;
    killed += this.blood.ring.killTag(tag);
    killed += this.globs.ring.killTag(tag);
    killed += this.falls.ring.killTag(tag);
    killed += this.smoke.ring.killTag(tag);
    killed += this.puffs.ring.killTag(tag);
    killed += this.streaks.ring.killTag(tag);
    for (const k in this.chips.rings) killed += this.chips.rings[k as ChipShape].killTag(tag);
    return killed;
  }

  /**
   * What a round throws off a wall it may go through, tagged so the bullet camera can take it back and throw it again when its own
   * round gets there. `more` adds to an earlier capture. 0 when another kind is running.
   */
  beginWallCapture(more = 0): number {
    if (this.activeImpactTag !== 0) return 0;
    const tag = more || this.nextImpactTag++;
    if (this.nextImpactTag >= 0x7fffffff) this.nextImpactTag = 1;
    for (const ring of this.wallRings()) ring.setAllocTag(tag);
    this.wallTag = tag;
    return tag;
  }

  endWallCapture(): void {
    if (this.activeImpactTag !== 0) return;
    for (const ring of this.wallRings()) ring.setAllocTag(0);
    this.wallTag = 0;
  }

  dropWallCapture(tag: number): void {
    if (tag > 0) for (const ring of this.wallRings()) ring.killTag(tag);
  }

  private wallTag = 0;
  /** The last pane a round broke on its way through, for the bullet camera to break again. */
  brokenPane?: { tag: number; center: THREE.Vector3; rotation: THREE.Quaternion; half: THREE.Vector3; impact?: THREE.Vector3; region?: GlassRegion };

  noteGlass(center: THREE.Vector3, rotation: THREE.Quaternion, half: THREE.Vector3, impact?: THREE.Vector3, region?: GlassRegion): void {
    if (this.wallTag) this.brokenPane = { tag: this.wallTag, center: center.clone(), rotation: rotation.clone(), half: half.clone(), impact: impact?.clone(), region };
  }

  private walled?: InstanceRing[];
  private wallRings(): InstanceRing[] {
    return this.walled ??= [this.smoke.ring, this.puffs.ring, this.streaks.ring, this.flashes.ring, this.glass.ring, this.shock.ring, this.heavySmoke.ring, ...Object.values(this.chips.rings)];
  }

  /** Smoothly fades out real-time impact shock rings and refraction hoops tagged with `tag` over `fadeDuration` seconds. */
  fadeImpactRings(tag: number, fadeDuration: number): number {
    if (tag <= 0) return 0;
    return (
      this.realWaves.fadeTag(tag, this.realNow, fadeDuration) +
      this.realShimmer.fadeTag(tag, this.realNow, fadeDuration)
    );
  }

  private setImpactTag(tag: number): void {
    this.blood.ring.setAllocTag(tag);
    this.globs.ring.setAllocTag(tag);
    this.falls.ring.setAllocTag(tag);
    this.stains.capturing = tag !== 0;
    this.smoke.ring.setAllocTag(tag);
    this.puffs.ring.setAllocTag(tag);
    this.streaks.ring.setAllocTag(tag);
    this.realWaves.ring.setAllocTag(tag);
    this.realShimmer.wake.setAllocTag(tag);
    for (const k in this.chips.rings) this.chips.rings[k as ChipShape].setAllocTag(tag);
  }

  /** Live particle count. Scans the rings, so debug use only. */
  countParticles(): number {
    const now = this.now;
    return (
      this.chips.countLive(now) + this.glass.ring.countLive(now) + this.paper.ring.countLive(now) + this.blood.ring.countLive(this.bloodNow) + this.streaks.ring.countLive(now) +
      this.smoke.ring.countLive(now) + this.puffs.ring.countLive(now)
    );
  }

  clear(): void {
    this.blastLoad = this.glassShards = 0;
    this.impacts.clear();
    this.hazes.clear();
    this.contacts?.clear();
    this.slugImpacts.clear();
    this.augerImpacts.clear();
    this.activeImpactTag = 0;
    this.chips.clear();
    this.glass.ring.clear();
    this.paper.ring.clear();
    this.blood.ring.clear();
    this.globs.ring.clear();
    this.falls.ring.clear();
    this.globRandom.seed(0x6c0b);
    this.crowns.seed(0);
    this.stains.clear();
    this.splashback.clear();
    this.flurryStains = null;
    this.streaks.ring.clear();
    this.smoke.ring.clear();
    this.heavySmoke.ring.clear();
    this.puffs.ring.clear();
    this.fire.clear();
    this.flashes.ring.clear();
    this.muzzle.ring.clear();
    this.viewFlashes.clear();
    this.muzzleView?.ring.clear();
    this.muzzleRings.ring.clear();
    this.muzzleRingsView?.ring.clear();
    this.trailRings.ring.clear();
    this.waves.ring.clear();
    this.realWaves.ring.clear();
    this.shock.ring.clear();
    this.lines.ring.clear();
    this.realLines.ring.clear();
    this.vapor.ring.clear();
    this.arcs.ring.clear();
    this.slashes.ring.clear();
    this.realSlashes.ring.clear();
    this.shimmer.clear();
    this.realShimmer.clear();
    this.walls.ring.clear();
    this.realWalls.ring.clear();
    this.hose.clear();
    this.bloodHose.clear();
    this.liquid?.clear();
    this.lens?.clear();
    for (const e of this.events) e.live = false;
    this.booked = 0;
    // Nothing is alive now, so float32 can start fresh.
    this.epoch = this.ctx.time.elapsed;
    this.playerEpoch = this.ctx.time.playerElapsed;
    this.bloodNow = 0;
    this.realNow = 0;
  }
}
