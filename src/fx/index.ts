/**
 * Effects. Every effect in the game goes through createFx(ctx).
 *
 * Particles live entirely on the GPU: emission writes a spawn record into a ring buffer and the vertex
 * shader evaluates motion from (record, time), so nothing is touched per frame after it is born.
 * Slow-mo, hit-stop and pause come for free from ctx.time.elapsed. See docs/notes/fx.md.
 */
import * as THREE from 'three';
import { clamp, rand } from '../core/math';
import type {
  BeamKind, BloodPuffKind, CharacterInstance, Ctx, EmitterHandle, EmitterPreset, ExplosionOptions, FxSystem, GameEvents, GlassRegion, GlobBurst, MuzzleKind, MuzzleOptions, SlashKind,
  ImpactSurface, PenetrationFace, RayHit, SliceFxKind, TracerKind, WoundAttachment, WoundHit,
} from '../core/contracts';
import type { Rag } from '../gore/rag';
import type { OrganPress, PressedPiece } from '../gore/organSqueeze';
import { Gore14 } from '../core/gore14';
import { FxCore } from './core';
import { FilmFx } from './film';
import type { FallTip } from './layers/falls';
import { bloodFall, globBurst, globDrop, globSeam, globTo } from './recipes/globs';
import { ContactFlecks } from './recipes/contactFlecks';
import { EmitterPool } from './emitters';
import { hot, hotInto, type Rgb } from './layers/shared';
import { CHIP, SPARK } from './palette';
import {
  bloodChop, bloodDrip, bloodHit, bloodJet, bloodMist, bloodPourSplash, bloodPuff, bloodPunch, bloodSpray, bloodStab,
  flurryPieceLand, flurryReleasePuff, flurryRibbonStain, gibBurst, gibTrail, headBurst, sliceLinePuff, sliceSeamSpray,
} from './recipes/blood';
import { bloodJetDrop, bloodJetMist } from './recipes/jetDrops';
import { chipBurst, hellfireBurst } from './recipes/bursts';
import { burst as cannonBurst } from './recipes/cannon';
import { embers, explosion, kneeBoom, thermoPulse } from './recipes/explosions';
import { heavyBlast, heavyTrail } from './recipes/heavyBlast';
import { glassBreak, impact } from './recipes/impacts';
import { haze, splash, steam, water } from './recipes/air';
import { paper } from './recipes/paper';
import { slugImpact } from './recipes/slugImpact';
import { kickBurst } from './recipes/kickBurst';
import { KneeTrailPool, type KneeTrailStats } from './recipes/kneeTrail';
import { augerImpact } from './recipes/augerImpact';
import * as misc from './recipes/misc';
import { foam } from './recipes/foam';
import { listen } from './recipes/movement';
import { heatSlug, isHeatSlug } from './recipes/heatSlug';
import { mattockSlugTracer } from './recipes/mattockSlug';
import { MuzzleSmoke } from './recipes/muzzleSmoke';
import { muzzleFlash, tracer } from './recipes/muzzle';
import { bulletHalves } from './recipes/halves';
import { dragonBreath } from './recipes/dragon';
import { hose, napalm, napalmSplash } from './recipes/napalm';
import { kilnHose, kilnPatch, kilnSplash } from './recipes/kilnFuel';
import { collapse } from './recipes/collapse';
import { fireGlow, fireSpit, flameLick, smokeWisp } from './recipes/fire';
import { ashFlakes } from './recipes/ash';
import { boneFlecks } from './recipes/bone';
import { phosSmoke, phosSpeck, phosSpit } from './recipes/phosphorus';

declare module '../core/contracts' {
  interface FxSystem {
    /** Transfer a single raised drop in first-person coordinates to the world on this frame. */
    gearDrop?(p: THREE.Vector3, v: THREE.Vector3, radius: number, seed: number): boolean;
    /** Contact and relative tangent from a loaded physics pair. */
    wetLanding?(support: NonNullable<RayHit['collider']>, point: THREE.Vector3, normal: THREE.Vector3,
      tangent: THREE.Vector3, speed: number, width: number, rag?: Rag): boolean;
    /** One squeeze against a verified supporting face. */
    organPress?(piece: PressedPiece, contact: OrganPress): boolean;
    /** Take a death pool off the fixed floor path, including a final refusal under load. */
    deathPool?(floor: RayHit, diameter: number, angle: number, seed: number): 'placed' | 'busy' | false;
    /** Take ownership of a measured part of a rotating tread's load. */
    treadDrop?(p: THREE.Vector3, v: THREE.Vector3, ink: number, seed: number, age: number, dose: object | null): boolean;
  }
}

const _star = new THREE.Color();
const _c: Rgb = { r: 0, g: 0, b: 0 };
const _eye = new THREE.Vector3();
const _tail = new THREE.Vector3();
const SHELL_CORE = hot(0xffb13d, 3.6);
const SHELL_FRONT = hot(0xffd486, 1.85);
const _vdir = new THREE.Vector3();

const CASINGS = {
  pistol: { size: 0.017, color: CHIP.brass, bounce: 0.44 },
  rifle: { size: 0.022, color: CHIP.brass, bounce: 0.44 },
  shotgun: { size: 0.034, color: CHIP.red, bounce: 0.34 },
  cannon: { size: 0.07, color: CHIP.brassDark, bounce: 0.38 },
  // The Sabot's discarded petals (recipes/dart.ts throws and books them; this row is their name and their place in the packing).
  petal: { size: 0.036, color: CHIP.orange, bounce: 0.34 },
  // The Sabot's own case: a rifle's shape, a hand long.
  necked: { size: 0.037, color: CHIP.brass, bounce: 0.4 },
} as const;

type CasingKind = keyof typeof CASINGS;
const CASING_KINDS = Object.keys(CASINGS) as CasingKind[];

class Fx implements FxSystem {
  private core!: FxCore;
  private readonly flecks = new ContactFlecks();
  private readonly muzzleSmoke = new MuzzleSmoke();
  private emitters!: EmitterPool;
  private kneeTrails!: KneeTrailPool;
  private readonly casingEvent: GameEvents['fx:casing'] = { position: new THREE.Vector3(), kind: 'pistol', strength: 0 };

  constructor(private readonly ctx: Ctx) {}

  init(): void {
    if (this.core) return;
    this.core = new FxCore(this.ctx);
    this.emitters = new EmitterPool(this.core);
    this.kneeTrails = new KneeTrailPool(this.core);
    this.ctx.events?.on?.('gore:limb', e => this.kneeTrails.onLimb(e.char, e.limb, e.mask));
    listen(this.ctx, this.core);
  }

  warm(): void {
    this.core?.primeWarm();
  }

  update(): void {
    this.emitters.update();
    this.muzzleSmoke.update(this.core);
    this.kneeTrails.update();
    this.core.runTinkles(this.onTinkle);
    this.core.runStains();
    this.core.syncFrame();
  }

  reset(): void {
    this.clear();
  }

  clear(): void {
    this.emitters.stopAll();
    this.muzzleSmoke.clear();
    this.kneeTrails.clear();
    this.core.clear();
  }

  /** `value` packs the casing kind in its integer part and the strength of the hit in its fraction. */
  private readonly onTinkle = (x: number, y: number, z: number, value: number): void => {
    const e = this.casingEvent;
    e.position.set(x, y, z);
    e.kind = CASING_KINDS[Math.floor(value)]!;
    e.strength = value - Math.floor(value);
    this.ctx.events.emit('fx:casing', e);
  };

  muzzleFlash(position: THREE.Vector3, dir: THREE.Vector3, kind: MuzzleKind, options: boolean | MuzzleOptions = false): void {
    const opts = typeof options === 'object' ? options : undefined;
    muzzleFlash(this.core, position, dir, kind, options === true, opts);
    if (options !== true && !opts?.sight && !(opts?.size && opts.size < 1)) this.muzzleSmoke.fire(this.core, position, kind, opts?.source, opts?.left, opts?.barrel);
  }

  muzzleBloom(at: THREE.Vector3, size: number, seconds: number, minPx: number, r: number, g: number, b: number): void {
    const core = this.core;
    const floor = minPx * core.uniforms.uPixelWorld.value * at.distanceTo(core.ctx.render.camera.position);
    _c.r = r * 0.35;
    _c.g = g * 0.35;
    _c.b = b * 0.35;
    core.muzzle.star(at.x, at.y, at.z, _c, Math.max(size, floor), core.playerNow, seconds, 0, 0, 1.15, 0.5, 4);
  }

  star(at: THREE.Vector3, size: number, seconds: number, color: THREE.ColorRepresentation, gain = 2, points = 4): void {
    const core = this.core;
    _star.set(color).multiplyScalar(gain);
    core.flashes.star(at.x, at.y, at.z, _star, size, core.now, seconds, points, 0.09, 0.55, 0.3, gain * 2.4);
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3, kind: TracerKind): void {
    if (isHeatSlug(kind)) heatSlug(this.core, from, to, kind);
    else if (kind === 'mattockSlug') mattockSlugTracer(this.core, from, to);
    else tracer(this.core, from, to, kind);
  }

  impact(position: THREE.Vector3, normal: THREE.Vector3, surface: ImpactSurface, scale?: number, face?: PenetrationFace): void {
    impact(this.core, position, normal, surface, scale, face);
  }

  castFlecks(hit: WoundHit, body?: WoundAttachment): void {
    if (body) this.core.contacts?.strike(hit, body, this.ctx.render.camera.position, this.core.bloodNow);
    this.flecks.cast(this.core, hit);
  }

  get contactAtCenter(): boolean {
    return this.core?.contacts?.atCenter(this.ctx.render.camera, this.core.bloodNow) ?? false;
  }

  glassBreak(center: THREE.Vector3, rotation: THREE.Quaternion, half: THREE.Vector3, impact?: THREE.Vector3, region?: GlassRegion): void {
    this.core.noteGlass(center, rotation, half, impact, region);
    glassBreak(this.core, center, rotation, half, impact, region);
  }

  paper(position: THREE.Vector3, velocity: THREE.Vector3, count: number, kind: 'sheet' | 'tuft' | 'leaf' = 'sheet', tint?: readonly [number, number, number], spread?: number): void {
    paper(this.core, position, velocity, count, kind, tint, spread);
  }

  haze(position: THREE.Vector3, normal: THREE.Vector3, size?: number): void {
    haze(this.core, position, normal, size);
  }

  water(position: THREE.Vector3, dir: THREE.Vector3, count: number, speed: number, wide?: boolean): void {
    water(this.core, position, dir, count, speed, wide);
  }

  steam(position: THREE.Vector3, size = 1): void {
    steam(this.core, position, size);
  }

  splash(position: THREE.Vector3, push: THREE.Vector3, litres: number): void {
    splash(this.core, position, push, litres);
  }

  kickBurst(position: THREE.Vector3, dir: THREE.Vector3, speed: number, dust = true): boolean {
    const drawn = kickBurst(this.core, position, dir, speed, undefined, dust);
    if (drawn) this.core.liquid?.pressure(position, dir, 0.88, speed * 0.22);
    return drawn;
  }

  kneeBoom(position: THREE.Vector3, floorDust = true): void {
    kneeBoom(this.core, position, floorDust);
  }

  foam(from: THREE.Vector3, to: THREE.Vector3): void {
    foam(this.core, from, to);
  }

  slugImpact(position: THREE.Vector3, normal: THREE.Vector3, surface: ImpactSurface, scale?: number): void {
    slugImpact(this.core, position, normal, surface, scale);
  }

  augerImpact(position: THREE.Vector3, normal: THREE.Vector3, surface: ImpactSurface): void {
    augerImpact(this.core, position, normal, surface);
  }

  shellCasing(position: THREE.Vector3, velocity: THREE.Vector3, kind: CasingKind, soundOnly = false): void {
    const core = this.core;
    const f = CASINGS[kind];
    const { x, y, z } = position;
    const floor = core.floorAt(x, y, z);
    const g = -20;
    if (!soundOnly) {
      const c = core.chips.begin('casing', f.color, core.birth, 1.8, g, floor, f.bounce, 0.55, 0.8);
      c.add(x, y, z, velocity.x, velocity.y, velocity.z, f.size, rand(-28, 28), rand(-28, 28), rand(-28, 28));
    }

    // Motion is on the GPU, but the arc is known exactly, so the sound can be booked now.
    const h = y - floor;
    if (floor > -1e5 && h >= 0) {
      const code = CASING_KINDS.indexOf(kind);
      let vy = velocity.y;
      let height = h;
      let t = 0;
      for (let i = 0; i < 3; i++) {
        const tc = (-vy - Math.sqrt(vy * vy - 2 * g * height)) / g;
        t += tc;
        if (t > 1.8) break;
        const hit = -(vy + g * tc);
        const px = x + velocity.x * t * 0.6;
        const pz = z + velocity.z * t * 0.6;
        core.bookTinkle(t, px, floor, pz, code + clamp(hit / 14, 0.05, 0.95));
        vy = hit * f.bounce;
        height = 0;
        if (vy < 1.2) break;
      }
    }
  }

  explosion(position: THREE.Vector3, options: ExplosionOptions): void {
    this.core.liquid?.pressure(position, null, options.radius, options.radius * 1.6);
    explosion(this.core, position, options);
  }

  thermoPulse(position: THREE.Vector3, radius: number): void {
    thermoPulse(this.core, position, radius);
  }

  heavyBlast(position: THREE.Vector3, scale = 1): void {
    heavyBlast(this.core, position, scale);
  }

  heavyTrail(position: THREE.Vector3, dir: THREE.Vector3): void {
    heavyTrail(this.core, position, dir);
  }

  primeHeavyBlast(): void {
    this.core.fire.prime();
  }

  thrust(position: THREE.Vector3, dir: THREE.Vector3, radius: number): void {
    misc.thrust(this.core, position, dir, radius);
  }

  ring(position: THREE.Vector3, dir: THREE.Vector3, color: THREE.ColorRepresentation, size?: number, style?: 'pressure'): void {
    misc.ring(this.core, position, dir, color, size, style);
  }

  vaporRing(position: THREE.Vector3, dir: THREE.Vector3, scale = 1, tracerLength = 0): void {
    const core = this.core;
    const s = Math.max(scale, 0.25);
    const lenSq = dir.lengthSq();
    if (lenSq > 1e-8) _vdir.copy(dir).multiplyScalar(1 / Math.sqrt(lenSq));
    else _vdir.set(0, 1, 0);
    const { x, y, z } = position;
    const { x: nx, y: ny, z: nz } = _vdir;
    const now = core.now;
    // The handheld 105 keeps the soft condensation front, with a sharper
    // incandescent ring expanding inside it and sparks falling behind the shell.
    if (tracerLength > 0) {
      _tail.copy(position).addScaledVector(_vdir, -tracerLength);
      core.lines.beam(_tail, position, SHELL_CORE, 0.115, now, 0.064, 3.8, 2);
      core.waves.add(x, y, z, nx, ny, nz, core.vaporRingOuter, 0.43, now, 0.215, 1.52 * s, 0.28, 1, -0.18);
      core.trailRings.add(x, y, z, nx, ny, nz, SHELL_FRONT, 0.65, now, 0.125, 0.91 * s, 0.105, 0.58, 0.6);
      const sparks = core.streaks.begin(SPARK.yellow, core.birth, 0.145, -6, -1e6, 0.032, 1.4, 2.5);
      for (let i = 0; i < 3; i++) {
        const kick = rand(16, 28);
        sparks.add(x, y, z, -nx * kick + rand(-5, 5), -ny * kick + rand(-5, 5), -nz * kick + rand(-5, 5), 0.026);
      }
      return;
    }
    // The broad front fades as a thinner trailing fold catches up.
    core.waves.add(x, y, z, nx, ny, nz, core.vaporRingOuter, 0.19, now, 0.17, 1.16 * s, 0.33, 1, -0.22);
    core.trailRings.add(x, y, z, nx, ny, nz, core.vaporRingInner, 0.12, now, 0.11, 0.72 * s, 0.42, 1, -0.31);
  }

  dragonBreath(position: THREE.Vector3, dir: THREE.Vector3): void {
    dragonBreath(this.core, position, dir);
  }

  sparks(position: THREE.Vector3, dir: THREE.Vector3, count: number, color?: THREE.ColorRepresentation): void {
    misc.sparks(this.core, position, dir, count, color);
  }

  smoke(position: THREE.Vector3, color?: THREE.ColorRepresentation, size?: number, seconds?: number): void {
    misc.smokePuff(this.core, position, color, size, seconds);
  }

  collapse(position: THREE.Vector3, weight?: number, way?: THREE.Vector3, air?: boolean): void {
    collapse(this.core, position, weight, way, air);
  }

  bloodJet(position: THREE.Vector3, dir: THREE.Vector3, intensity?: number): void {
    bloodJet(this.core, position, dir, intensity);
  }

  bloodStab(position: THREE.Vector3, into: THREE.Vector3, out?: THREE.Vector3): void {
    bloodStab(this.core, position, into, out);
  }

  bloodPunch(position: THREE.Vector3, outward: THREE.Vector3, crushed: boolean): void {
    bloodPunch(this.core, position, outward, crushed);
  }

  bloodChop(position: THREE.Vector3, across: THREE.Vector3): void {
    bloodChop(this.core, position, across);
  }

  bloodHit(position: THREE.Vector3, dir: THREE.Vector3, intensity?: number): void {
    bloodHit(this.core, position, dir, intensity);
  }

  bloodMist(position: THREE.Vector3, size?: number, kind?: BloodPuffKind): void {
    bloodMist(this.core, position, size, kind);
  }

  bloodPuff(position: THREE.Vector3, dir: THREE.Vector3, weight?: number, scale?: number, kind?: BloodPuffKind): void {
    bloodPuff(this.core, position, dir, weight, scale, kind);
  }

  sliceLinePuff(segments: readonly number[], tangent: THREE.Vector3, normal: THREE.Vector3, kind?: SliceFxKind): void {
    sliceLinePuff(this.core, segments, tangent, normal, kind);
  }

  sliceSeamSpray(segments: readonly number[], normal: THREE.Vector3, kind?: SliceFxKind, scale?: number): void {
    sliceSeamSpray(this.core, segments, normal, kind, scale);
    if (Gore14.globs && (kind ?? 'blood') === 'blood') globSeam(this.core, segments, normal, scale ?? 1);
  }

  beginFlurryStains(origin: THREE.Vector3, pieceCount: number): void {
    this.core.beginFlurryStains(origin, pieceCount);
  }

  flurryReleasePuff(position: THREE.Vector3, dir: THREE.Vector3, scale?: number): void {
    flurryReleasePuff(this.core, position, dir, scale);
  }

  blinkStreak(from: THREE.Vector3, to: THREE.Vector3, duration?: number): void {
    misc.blinkStreak(this.core, from, to, duration);
  }

  flurryPieceLand(position: THREE.Vector3, velocity: THREE.Vector3, floorY?: number): boolean {
    return flurryPieceLand(this.core, position, velocity, floorY);
  }

  flurryRibbonStain(position: THREE.Vector3, velocity: THREE.Vector3, ribbonId?: number): boolean {
    return flurryRibbonStain(this.core, position, velocity, ribbonId);
  }

  headBurst(position: THREE.Vector3, dir: THREE.Vector3): void {
    headBurst(this.core, position, dir);
  }

  gibBurst(position: THREE.Vector3, dir: THREE.Vector3, force: number): void {
    gibBurst(this.core, position, dir, force);
  }

  globBurst(position: THREE.Vector3, dir: THREE.Vector3, burst: GlobBurst): void {
    if (Gore14.globs) globBurst(this.core, position, dir, burst);
  }

  bloodFall(tip: FallTip, at: THREE.Vector3, v: THREE.Vector3, across: THREE.Vector3, width: number, thick: number, tone = 0.2): void {
    bloodFall(this.core, tip, at, v, across, width, thick, tone);
  }

  globTo(from: THREE.Vector3, point: THREE.Vector3, normal: THREE.Vector3, size: number): boolean {
    return Gore14.carried && globTo(this.core, from, point, normal, size);
  }

  globDrop(position: THREE.Vector3, velocity: THREE.Vector3, size: number, gravity: number): void {
    if (Gore14.globs) globDrop(this.core, position, velocity, size, gravity);
  }

  bloodSpray(position: THREE.Vector3, dir: THREE.Vector3, weight: number, radial?: boolean, random?: () => number): void {
    bloodSpray(this.core, position, dir, weight, radial, random);
  }

  bloodDrip(position: THREE.Vector3, velocity?: THREE.Vector3, size?: number, released?: boolean, random?: () => number): void {
    bloodDrip(this.core, position, velocity, size, released, random);
  }

  gearDrop(p: THREE.Vector3, v: THREE.Vector3, radius: number, seed: number): boolean {
    return this.core.liquid?.gearDrop(p, v, radius, seed) ?? false;
  }

  wetLanding(support: NonNullable<RayHit['collider']>, p: THREE.Vector3, n: THREE.Vector3,
    tangent: THREE.Vector3, speed: number, width: number, rag?: Rag): boolean {
    const core = this.core;
    return core.liquid?.runoff.pools.landing(core.bloodNow, support, p, n, tangent, speed, width, rag) ?? false;
  }

  organPress(piece: PressedPiece, contact: OrganPress): boolean {
    return this.core.liquid?.organPress(piece, contact) ?? false;
  }

  deathPool(floor: RayHit, diameter: number, angle: number, seed: number) {
    const core = this.core;
    return core?.liquid?.runoff.pools.deathPool(core.bloodNow, floor, diameter, angle, seed) ?? false;
  }

  treadDrop(p: THREE.Vector3, v: THREE.Vector3, ink: number, seed: number, age: number, dose: object | null): boolean {
    return this.core.liquid?.treadDrop(p, v, ink, seed, age, dose) ?? false;
  }

  bloodPourSplash(position: THREE.Vector3, isStream = false): void {
    bloodPourSplash(this.core, position, isStream);
  }

  gibTrail(position: THREE.Vector3, velocity: THREE.Vector3, size?: number): void {
    gibTrail(this.core, position, velocity, size);
  }

  attachEmitter(target: THREE.Object3D, preset: EmitterPreset, offset?: THREE.Vector3, seconds?: number, dir?: THREE.Vector3): EmitterHandle {
    return this.emitters.attach(target, preset, offset, seconds, dir);
  }

  chips(position: THREE.Vector3, color: THREE.ColorRepresentation, count: number, hellfire = false): void {
    const core = this.core;
    const { x, y, z } = position;
    const floor = core.floorAt(x, y, z);
    hotInto(_c, color, 2.1);
    if (hellfire) hellfireBurst(core, x, y, z, _c, count, floor);
    else chipBurst(core, x, y, z, _c, count, floor);
  }

  beam(from: THREE.Vector3, to: THREE.Vector3, kind: BeamKind, width?: number, seconds?: number): void {
    misc.beam(this.core, from, to, kind, width, seconds);
  }

  arc(from: THREE.Vector3, to: THREE.Vector3, color?: THREE.ColorRepresentation, seconds?: number, width?: number): void {
    misc.arc(this.core, from, to, color, seconds, width);
  }

  slash(center: THREE.Vector3, normal: THREE.Vector3, startDir: THREE.Vector3, arc: number, radius: number, kind: SlashKind = 'light', bloodAt?: number): number {
    return misc.slash(this.core, center, normal, startDir, arc, radius, kind, bloodAt);
  }

  stainSlash(handle: number, bloodAt: number): void {
    misc.stainSlash(this.core, handle, bloodAt);
  }

  flame(position: THREE.Vector3, dir: THREE.Vector3, intensity?: number): void {
    misc.flame(this.core, position, dir, intensity);
  }

  jet(position: THREE.Vector3, dir: THREE.Vector3, count?: number): void {
    misc.jet(this.core, position, dir, count);
  }

  frostShatter(position: THREE.Vector3, dir: THREE.Vector3, scale?: number): void {
    misc.frostShatter(this.core, position, dir, scale);
  }

  embers(position: THREE.Vector3, count: number, spread = 1): void {
    embers(this.core, position.x, position.y, position.z, spread, count);
  }

  dust(position: THREE.Vector3, normal: THREE.Vector3, scale?: number): void {
    misc.dust(this.core, position, normal, scale);
  }

  slam(position: THREE.Vector3, amount: number): void {
    misc.slam(this.core, position, amount);
  }

  dashStreaks(position: THREE.Vector3, dir: THREE.Vector3): void {
    misc.dashStreaks(this.core, position, dir);
  }

  bulletHalves(position: THREE.Vector3, dir: THREE.Vector3, parry = false): void {
    bulletHalves(this.core, position, dir, parry);
  }

  jumpPad(position: THREE.Vector3, normal: THREE.Vector3, color?: THREE.ColorRepresentation): void {
    misc.jumpPad(this.core, position, normal, color);
  }

  pickupSparkle(position: THREE.Vector3, color?: THREE.ColorRepresentation): void {
    misc.pickupSparkle(this.core, position, color);
  }

  spawnIn(position: THREE.Vector3, color?: THREE.ColorRepresentation, height?: number): void {
    misc.spawnIn(this.core, position, color, height);
  }

  wallSparks(position: THREE.Vector3, normal: THREE.Vector3, along: THREE.Vector3): void {
    misc.wallSparks(this.core, position, normal, along);
  }

  lensBlood(amount: number): void {
    this.core.lens?.splatter(clamp(amount));
  }

  heatShimmer(position: THREE.Vector3, radius: number, seconds: number): void {
    this.core.shimmer.add(position.x, position.y, position.z, radius, this.core.now, seconds, 1, 0);
  }

  burst(position: THREE.Vector3, normal: THREE.Vector3, scale?: number, onBody?: boolean): void {
    cannonBurst(this.core, position, normal, scale, onBody);
  }

  inhale(to: THREE.Vector3, reach: number, count: number, color?: THREE.ColorRepresentation): void {
    misc.inhale(this.core, to, reach, count, color);
  }

  hose(chain: Float32Array, count: number): void {
    hose(this.core, chain, count);
    kilnHose(this.core, chain, count);
  }

  bloodHose(chain: Float32Array, count: number): void {
    // The camera can ride on a rig, so its world position and not its local one.
    const m = this.core.ctx.render.camera.matrixWorld.elements;
    this.core.bloodHose.draw(chain, count, _eye.set(m[12]!, m[13]!, m[14]!));
  }

  bloodJetDrop(position: THREE.Vector3, velocity: THREE.Vector3, size?: number, floor?: number): void {
    bloodJetDrop(this.core, position, velocity, size, floor);
  }

  bloodJetMist(position: THREE.Vector3, dir: THREE.Vector3, strength?: number): void {
    bloodJetMist(this.core, position, dir, strength);
  }

  napalm(position: THREE.Vector3, normal: THREE.Vector3, radius: number, heat: number): void {
    napalm(this.core, position, normal, radius, heat);
  }

  napalmSplash(position: THREE.Vector3, normal: THREE.Vector3): void {
    napalmSplash(this.core, position, normal);
  }

  kilnSplash(position: THREE.Vector3, normal: THREE.Vector3, fuel: 0 | 1 | 2): void {
    kilnSplash(this.core, position, normal, fuel);
  }

  kilnPatch(position: THREE.Vector3, normal: THREE.Vector3, radius: number, heat: number, fuel: 0 | 1 | 2): void {
    kilnPatch(this.core, position, normal, radius, heat, fuel);
  }

  flameLick(position: THREE.Vector3, size: number, heat = 1): void {
    flameLick(this.core, position.x, position.y, position.z, size, heat);
  }

  smokeWisp(position: THREE.Vector3, size: number, strength = 1, close?: THREE.Vector3): void {
    smokeWisp(this.core, position.x, position.y, position.z, size, strength, close);
  }

  fireGlow(position: THREE.Vector3, radius: number, strength = 1): void {
    fireGlow(this.core, position.x, position.y, position.z, radius, strength);
  }

  fireSpit(position: THREE.Vector3, floor = -1e6): void {
    fireSpit(this.core, position.x, position.y, position.z, floor);
  }

  ashFlakes(position: THREE.Vector3, size: number, heat: number): void {
    ashFlakes(this.core, position.x, position.y, position.z, size, heat);
  }

  boneFlecks(position: THREE.Vector3, dir: THREE.Vector3, count: number): void {
    boneFlecks(this.core, position, dir, count);
  }

  phosSpeck(position: THREE.Vector3, size: number, heat: number, life: number): void {
    phosSpeck(this.core, position.x, position.y, position.z, size, heat, life);
  }

  phosSpit(position: THREE.Vector3, out: THREE.Vector3, count: number, floor = -1e6): void {
    phosSpit(this.core, position.x, position.y, position.z, out.x, out.y, out.z, count, floor);
  }

  phosSmoke(position: THREE.Vector3, size: number): void {
    phosSmoke(this.core, position.x, position.y, position.z, size);
  }

  kneeTrail(char: CharacterInstance): void {
    this.kneeTrails.start(char);
  }

  kneeTrailStop(char: CharacterInstance): void {
    this.kneeTrails.stop(char);
  }

  kneeTrailStats(): KneeTrailStats {
    return this.kneeTrails.stats();
  }

  beginImpactCapture(): number {
    return this.core.beginImpactCapture();
  }

  endImpactCapture(tag: number): void {
    this.core.endImpactCapture(tag);
  }

  despawnImpactCapture(tag: number): number {
    return this.core.despawnImpactCapture(tag);
  }

  beginWallCapture(more?: number): number {
    return this.core.beginWallCapture(more);
  }

  endWallCapture(): void {
    this.core.endWallCapture();
  }

  dropWallCapture(tag: number): void {
    this.core.dropWallCapture(tag);
  }

  private filmFx?: FilmFx;
  /** The bullet camera's own dust and chips, built on the first round it follows through a wall. */
  get film(): FilmFx {
    return this.filmFx ??= new FilmFx(this.core);
  }

  fadeImpactRings(tag: number, fadeDuration: number): number {
    return this.core.fadeImpactRings(tag, fadeDuration);
  }

  /** Debug counters for sandboxes and the debug overlay. Scans the rings: not for per-frame use. */
  stats(): { particles: number; emitters: number } {
    return { particles: this.core.countParticles(), emitters: this.emitters.count };
  }
}

/** Builds the system. Call after ctx.render and ctx.physics exist; `update` runs once per frame. */
export function createFx(ctx: Ctx): Fx {
  const fx = new Fx(ctx);
  fx.init();
  return fx;
}

export type { Fx };
