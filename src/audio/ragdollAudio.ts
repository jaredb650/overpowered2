/**
 * HL2/GMod-style loose ragdoll audio controller.
 *
 * Turns gore's physics signals into four acoustic channels without touching Rapier contact queues:
 *   1. Directional impacts (Body Material × World Surface × Velocity Band × Part Kind).
 *   2. Micro-bumps & settling knocks (`ragdoll_bump` / `mech_ragdoll_bump`) on their own token budget.
 *   3. Loose movement foley (`ragdoll_rustle`, `ragdoll_gear_rattle`, `ragdoll_joint_crack`) on a close-range budget.
 *   4. 3-slot continuous 3D scrape loop pool (`ragdoll_scrape_*_loop` / `mech_ragdoll_scrape_loop`) driven by slide speed.
 */
import { Vector3 } from 'three';
import {
  CG, type AudioSystem, type Ctx, type GameEvents, type LoopHandle, type LoopOptions,
  type RagdollSlide, type RayHit, type SurfaceKind,
} from '../core/contracts';
import { clamp, lerp, mulberry32, rand } from '../core/math';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import { DEAD_HANDLE } from './voices';
import { closeSound, hardFloor, type ImpactOptions, type Landing } from './contactAcoustics';

/**
 * Landings past this range are never worth a voice. A body flung by a blast or by TIAMAT comes down 30 to 60 m from where
 * it was hit, so this reaches past that; the catalogue's `far` (95 to 140 m) does the fading.
 */
const LANDING_RANGE = 100;
/** Knocks, settling bumps and gib chunks are small sounds: past this they are not worth a token. */
const KNOCK_RANGE = 55;
/** Full multi-limb, directional-probe, rustle, and gear-rattle detail inside this radius. */
const DETAIL_RANGE = 18;
/** Continuous scrape loops are audible within this radius. */
const SCRAPE_RANGE = 25;

/**
 * Token budgets: landings, gib chunks, micro-bumps, and loose-motion foley never steal from each other. A gib throws thirty
 * pieces at once; on the landings' budget they used to spend it all, and the bodies that came down after were silent.
 * Hard body slams (`HARD_SLAM_AT` and up) have a small budget of their own besides, so the landing that matters most is
 * heard however busy the rest of the pile is.
 */
const LANDING_RATE = 10;
const LANDING_BURST = 6;
const SLAM_RATE = 4;
const SLAM_BURST = 3;
const ORGAN_RATE = 6;
const ORGAN_BURST = 3;
const BUMP_RATE = 6;
const BUMP_BURST = 3;
const FOLEY_RATE = 5;
const FOLEY_BURST = 3;

/** Contact strength thresholds. */
const BUMP_BELOW = 0.25;
const SOFT_BODY_BELOW = 0.45;
const WET_LAYER_AT = 0.55;
const HARD_SLAM_AT = 0.72;
/**
 * A body flung into the floor or a wall (a blast, TIAMAT's smack or throw): about 10 m/s and up going in. It takes the
 * owner's heavy slam (`ragdoll_slam_heavy`) in place of `ragdoll_impact_hard`, and half the time a bone breaking on top.
 */
const HEAVY_SLAM_AT = 0.85;
const BONE_BREAK_CHANCE = 0.5;
/** A limb or head arriving this hard can break too, less often: flung bodies mostly come down limb first. */
const LIMB_BREAK_AT = 0.92;
const LIMB_BREAK_CHANCE = 0.3;
/** Bone breaks heard per second and at once, so a pile of flung bodies crunches a few times, not every time. */
const BONE_RATE = 2;
const BONE_BURST = 2;
const DRAG_AT = 0.7;
const DRAG_CHANCE = 0.15;

/** Surface probe length (along -dir for wall/floor impacts, or straight down for scrapes). */
const SURFACE_PROBE = 1.6;

/** Continuous sliding scrape loop pool: at most 3 simultaneous 3D loops so gunfire keeps its headroom. */
const SCRAPE_SLOTS = 3;
const SCRAPE_SCAN_SECONDS = 0.1;
const SCRAPE_START_SPEED = 0.75;
const SCRAPE_STOP_SPEED = 0.5;
const SCRAPE_HOLD_SECONDS = 0.08;
const SCRAPE_FULL_SPEED = 8.0;
const FOLEY_SEED = 0x72616773;

interface ScrapeSlot {
  uid: number;
  loopId: string;
  handle: LoopHandle;
  hold: number;
  wetPeak: number;
  readonly pos: Vector3;
}

export class RagdollAudio {
  // Choose accents independently of both gameplay and which takes the mixer has loaded.
  private variation = mulberry32(FOLEY_SEED);
  private readonly playOpts: ImpactOptions = {};
  private readonly landing: Landing = { kind: 'body', strength: 0, speed: 0, surface: 'concrete', wet: false, pool: false };
  private readonly velocity = new Vector3();
  private fragmentFrame = -1;
  private bodyFrame = -1;
  private readonly loopOpts: LoopOptions = {};
  private readonly probeFrom = new Vector3();
  private readonly probeDir = new Vector3();
  private readonly probeDown = new Vector3(0, -1, 0);
  private readonly probeHit: RayHit = {
    point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null,
  };

  private landingTokens = LANDING_BURST;
  private slamTokens = SLAM_BURST;
  private organTokens = ORGAN_BURST;
  private bumpTokens = BUMP_BURST;
  private boneTokens = BONE_BURST;
  private foleyTokens = FOLEY_BURST;

  private readonly scrapes: ScrapeSlot[] = Array.from({ length: SCRAPE_SLOTS }, () => ({
    uid: -1, loopId: '', handle: DEAD_HANDLE, hold: 0, wetPeak: 0, pos: new Vector3(),
  }));
  private scrapeClock = 0;

  constructor(private readonly ctx: Ctx, private readonly audio: AudioSystem) {}

  private vary(lo = 0, hi = 1): number {
    return Gore6.foley ? lerp(lo, hi, this.variation()) : rand(lo, hi);
  }

  private play(id: string, position: Vector3, volume = 1, pitch = 1, delay = 0, duration?: number, contact?: Landing): void {
    const o = this.playOpts;
    o.position = position;
    o.volume = volume;
    o.pitch = pitch;
    o.delay = delay;
    o.duration = duration;
    o.contact = contact;
    o.localVariation = Gore6.foley;
    this.audio.play(id, o);
  }

  /** Probes what surface a ragdoll struck: casts along `-dir` first (walls/ceilings/floors), then falls back downward. */
  private probeSurface(position: Vector3, dir?: Vector3): SurfaceKind {
    this.probeHit.collider = null;
    const physics = this.ctx.physics;
    if (!physics?.raycastInto) return 'concrete';
    if (dir && dir.lengthSq() > 0.01) {
      this.probeDir.copy(dir).normalize();
      this.probeFrom.copy(position).addScaledVector(this.probeDir, 0.25);
      this.probeDir.negate();
      if (physics.raycastInto(this.probeFrom, this.probeDir, SURFACE_PROBE, CG.World, this.probeHit)) {
        return this.probeHit.surface;
      }
    }
    this.probeFrom.copy(position);
    this.probeFrom.y += 0.3;
    if (physics.raycastInto(this.probeFrom, this.probeDown, SURFACE_PROBE, CG.World, this.probeHit)) {
      return this.probeHit.surface;
    }
    return 'concrete';
  }

  /** Read the actual receiver of the near impact. Bodies already did this
   * probe. Loose pieces only probe after the organ budget admits them.
   * Explicit surfaces bypass it, including a landing on another body. */
  private receiver(e: GameEvents['gore:impact'], surface: SurfaceKind): Landing {
    const l = this.landing;
    l.kind = e.kind === 'organ' ? 'fragment' : 'body';
    if (l.kind === 'fragment') this.fragmentFrame = this.ctx.time.frame;
    else this.bodyFrame = this.ctx.time.frame;
    l.strength = e.strength;
    l.surface = surface;
    l.wet = e.wet !== false;
    l.speed = 0;
    const hit = this.probeHit;
    const measured = !e.surface && hit.collider !== null;
    const p = measured ? hit.point : e.position;
    l.pool = surface !== 'flesh' && (measured ? hit.normal.y > 0.55 : !e.dir || e.dir.y > 0.55)
      && this.ctx.gore?.wetAt?.(p.x, p.y, p.z, measured ? 0.085 : 0.16) === true;
    const body = measured ? hit.collider?.parent() : null;
    if (body && !body.isFixed()) {
      body.velocityAtPoint(p, this.velocity);
      const speed = this.velocity.length();
      if (Number.isFinite(speed)) l.speed = Math.min(20, speed);
    }
    hit.collider = null;
    return l;
  }

  /** Squared distance from the listener, defaulting to 0 in player-less sandboxes where `player` is a no-op stub. */
  private listenerDistSq(position: Vector3): number {
    const p = this.ctx.player?.position;
    return p && typeof p.x === 'number' ? position.distanceToSquared(p) : 0;
  }

  /** Handles `gore:impact` events. Payload is reused by Gore, so nothing is retained. */
  onImpact(e: GameEvents['gore:impact'], separateGear = false): void {
    const { position, strength, kind } = e;
    if (!Number.isFinite(strength)) return;
    const distSq = this.listenerDistSq(position);
    if (distSq > LANDING_RANGE * LANDING_RANGE) return;

    const material = e.material ?? 'flesh';
    const massScale = e.massScale ?? 1;
    const massPitch = clamp(1 / Math.pow(Math.max(massScale, 0.25), 0.22), 0.78, 1.18);
    const close = distSq <= DETAIL_RANGE * DETAIL_RANGE;
    const small = kind === 'organ' || strength < BUMP_BELOW;
    if (small && distSq > KNOCK_RANGE * KNOCK_RANGE) return;

    // Micro-bump / settling knock band (below 0.25) on its own token budget.
    if (kind !== 'organ' && strength < BUMP_BELOW) {
      if (this.bumpTokens < 1) return;
      this.bumpTokens--;
      const bumpVol = 0.55 + 1.8 * strength;
      const bumpPitch = (kind === 'body' ? this.vary(0.9, 1) : this.vary(1.05, 1.2)) * massPitch;
      if (material === 'machine') {
        this.play('mech_ragdoll_bump', position, bumpVol, bumpPitch);
      } else {
        this.play('ragdoll_bump', position, bumpVol, bumpPitch);
        if (material === 'armored' && close && strength > 0.14 && this.foleyTokens >= 1) {
          this.foleyTokens--;
          this.play('ragdoll_gear_rattle', position, 0.26 + strength * 0.85, this.vary(0.92, 1.08), 0.015);
        }
      }
      return;
    }

    // Distance LOD: beyond 18 m, skip quiet limb/head taps so distant fights keep headroom for bodies.
    if (!close && kind !== 'body' && kind !== 'organ' && strength < 0.45) return;

    if (kind === 'organ') {
      // Reserve the last start for a substantial wet landing behind the first spray of fragments.
      if (this.organTokens < (e.wet === false || strength < BUMP_BELOW ? 2 : 1)) return;
      this.organTokens--;
    } else if (this.landingTokens >= 1) {
      this.landingTokens--;
    } else if (kind === 'body' && strength >= HARD_SLAM_AT && this.slamTokens >= 1) {
      this.slamTokens--;
    } else {
      return;
    }

    const volume = 0.35 + 0.65 * strength;
    const pitch = (1.08 - 0.16 * strength) * massPitch;
    const isWet = e.wet !== false && strength > WET_LAYER_AT;

    // Machine ragdolls (skitter, drone, titan) always sound metallic/mechanical.
    if (material === 'machine') {
      const partPitch = kind === 'body' ? pitch : pitch * 1.15;
      this.play('mech_ragdoll_impact', position, volume, partPitch);
      if (strength > 0.62) this.play('mech_ragdoll_bump', position, volume * 0.55, partPitch * 0.9, 0.045);
      return;
    }

    // At most one body and one fragment with full detail per frame, even in
    // a pile. The remainder still play under their ordinary token budgets.
    const closeDetail = separateGear && close && DevFlags.landingSound && closeSound()
      && (kind === 'organ' ? this.fragmentFrame : this.bodyFrame) !== this.ctx.time.frame;
    if (kind === 'organ') {
      const sound = closeDetail ? this.receiver(e, e.surface ?? this.probeSurface(position, e.dir)) : undefined;
      if (e.wet === false) this.play('ragdoll_bump', position, volume * 0.65, pitch * 1.24, 0, undefined, sound);
      else if (strength < BUMP_BELOW) this.play('gib_pat', position, 0.4 + 2 * strength, pitch, 0, undefined, sound);
      else this.play('gib_flop', position, 0.55 + 0.45 * strength, pitch, 0, undefined, sound);
      return;
    }

    const surface = e.surface ?? (kind === 'body' || close ? this.probeSurface(position, e.dir) : 'concrete');
    const isMetal = hardFloor(surface);

    switch (kind) {
      case 'body': {
        const sound = closeDetail ? this.receiver(e, surface) : undefined;
        if (surface === 'dirt') {
          this.play('ragdoll_impact_dirt', position, volume, pitch, 0, undefined, sound);
        } else if (surface === 'flesh') {
          this.play('ragdoll_impact_flesh', position, volume, pitch, 0, undefined, sound);
        } else if (surface === 'glass') {
          this.play('ragdoll_impact_glass', position, volume, pitch, 0, undefined, sound);
        } else if (isMetal) {
          this.play('body_fall_metal', position, strength < SOFT_BODY_BELOW ? volume * 0.85 : volume, pitch, 0, undefined, sound);
          if (strength < SOFT_BODY_BELOW) this.play('ragdoll_impact_soft', position, volume * 0.5, pitch, 0.01);
        } else if (strength < SOFT_BODY_BELOW) {
          this.play('ragdoll_impact_soft', position, volume, pitch, 0, undefined, sound);
        } else {
          this.play('body_fall_concrete', position, volume, pitch, 0, undefined, sound);
        }

        // High-speed wall/floor slam weight layer: the owner's heavy slam for a flung body, the generic one under it.
        if (strength >= HEAVY_SLAM_AT) {
          this.play('ragdoll_slam_heavy', position, volume * 0.95, pitch * this.vary(0.94, 1.02), 0.004);
          this.boneBreak(position, volume, pitch, BONE_BREAK_CHANCE);
        } else if (strength >= HARD_SLAM_AT) {
          this.play('ragdoll_impact_hard', position, volume * 0.82, pitch * 0.96, 0.006);
        }
        // Armored gear thud & tactical rattle layer.
        if (material === 'armored' && strength >= 0.32) {
          // Let the floor speak, then the loaded plate, then the loose fittings.
          // Keep the original pair of starts and draw once for the rattle as before.
          const separate = separateGear && close && DevFlags.landingSound;
          const lag = separate ? 0.038 + 0.087 * strength : 0;
          this.play('ragdoll_armor_thud', position, volume * 0.72, pitch, separate ? 0.022 : 0.008,
            separate ? 0.205 : undefined);
          if (close && strength >= 0.52) {
            this.play('ragdoll_gear_rattle', position, volume * (separate ? 0.65 : 0.5),
              this.vary(0.92, 1.08) * (separate ? massPitch : 1), 0.055 + lag, separate ? 0.39 : undefined);
          }
        }
        // The floor takes the first transient. The wet layer is softer on dirt, brighter on metal.
        const detail = DevFlags.landingSound && close;
        if (isWet) {
          const soft = surface === 'dirt' || surface === 'flesh';
          const weight = clamp((massScale - 0.45) / 1.75);
          const level = detail ? (soft ? 0.4 : 0.72) + 0.22 * weight : 0.6;
          const rate = detail ? (isMetal ? 1.12 : soft ? 0.84 : 1) : 1;
          this.play('flesh_slosh', position, volume * level, pitch * rate, 0.03, undefined, sound);
        }
        if (surface === 'lava') this.play('char_sizzle', position, volume * 0.8, this.vary(0.9, 1.1), 0.02);
        if (e.wet !== false && strength > DRAG_AT && this.vary() < DRAG_CHANCE) {
          // This accent can last 1.2 s. Leave the sustained sound to the moving scrape below.
          this.play('body_drag', position, volume * 0.65, 1, 0.12, detail ? 0.32 : undefined);
        }
        break;
      }
      case 'limb': {
        if (isMetal) this.play('limb_thud_metal', position, volume, pitch);
        else if (surface === 'flesh') this.play('ragdoll_impact_flesh', position, volume * 0.8, pitch * 1.12);
        else if (surface === 'glass') this.play('ragdoll_impact_glass', position, volume * 0.75, pitch * 1.15);
        else if (surface === 'dirt') this.play('ragdoll_impact_dirt', position, volume * 0.75, pitch * 1.15);
        else this.play('limb_thud', position, volume, pitch);
        if (strength >= LIMB_BREAK_AT) this.boneBreak(position, volume * 0.85, pitch * 1.06, LIMB_BREAK_CHANCE);
        if (material === 'armored' && strength >= 0.45) {
          this.play('ragdoll_armor_thud', position, volume * 0.45, pitch * 1.18, 0.008);
        }
        if (isWet) this.play('gore_splat', position, volume * 0.7, pitch, 0.01);
        break;
      }
      case 'head': {
        if (isMetal) this.play('head_thud_metal', position, volume, pitch);
        else if (surface === 'glass') this.play('ragdoll_impact_glass', position, volume * 0.85, pitch * 1.08);
        else if (surface === 'flesh') this.play('ragdoll_impact_flesh', position, volume * 0.85, pitch * 1.05);
        else this.play('head_thud', position, volume, pitch);
        if (strength >= LIMB_BREAK_AT) this.boneBreak(position, volume * 0.85, pitch * 1.04, LIMB_BREAK_CHANCE);
        if (material === 'armored' && strength >= 0.35) {
          this.play('ragdoll_armor_thud', position, volume * 0.55, pitch * 1.2, 0.006);
        }
        if (isWet) this.play('wet_squelch', position, volume * 0.6, pitch, 0.02);
        break;
      }
    }
  }

  /** A bone breaking under a flung body's landing, on its own small budget. Machines have no bones and never get here. */
  private boneBreak(position: Vector3, volume: number, pitch: number, chance: number): void {
    if (this.boneTokens < 1 || this.vary() >= chance) return;
    this.boneTokens--;
    this.play('ragdoll_bone_break', position, volume, pitch * this.vary(0.95, 1.05), 0.012);
  }

  /** Handles loose cloth, gear, joints and spills (`gore:rustle`). */
  onRustle(e: GameEvents['gore:rustle']): void {
    if (!Number.isFinite(e.strength) || e.strength <= 0) return;
    if (this.listenerDistSq(e.position) > DETAIL_RANGE * DETAIL_RANGE) return;
    // The chunk field already groups each spill. Keep it audible under the falling body's gear.
    if (e.kind === 'slosh') {
      this.play('gib_slosh', e.position, e.strength, e.strength < 1 ? 1.15 : 1);
      return;
    }
    if (this.foleyTokens < 1) return;
    this.foleyTokens--;
    const vol = 0.35 + 0.55 * e.strength;
    switch (e.kind) {
      case 'rustle':
        this.play('ragdoll_rustle', e.position, vol, this.vary(0.9, 1.12));
        break;
      case 'gear':
        this.play('ragdoll_gear_rattle', e.position, vol, this.vary(0.92, 1.1));
        break;
      case 'joint':
        this.play('ragdoll_joint_crack', e.position, 0.4 + 0.5 * e.strength, this.vary(0.88, 1.14));
        break;
    }
  }

  /** Refills token buckets and updates the 3-slot continuous scrape loop pool. */
  update(dt: number): void {
    this.landingTokens = Math.min(LANDING_BURST, this.landingTokens + LANDING_RATE * dt);
    this.slamTokens = Math.min(SLAM_BURST, this.slamTokens + SLAM_RATE * dt);
    this.organTokens = Math.min(ORGAN_BURST, this.organTokens + ORGAN_RATE * dt);
    this.bumpTokens = Math.min(BUMP_BURST, this.bumpTokens + BUMP_RATE * dt);
    this.boneTokens = Math.min(BONE_BURST, this.boneTokens + BONE_RATE * dt);
    this.foleyTokens = Math.min(FOLEY_BURST, this.foleyTokens + FOLEY_RATE * dt);

    const slides = this.ctx.gore?.slidingRagdolls?.();
    if (!slides) return;
    const maxDistSq = SCRAPE_RANGE * SCRAPE_RANGE;

    this.scrapeClock -= dt;
    const scan = this.scrapeClock <= 0;
    if (scan) this.scrapeClock = SCRAPE_SCAN_SECONDS;

    // 1. Update active scrape slots, releasing any that stopped or moved out of range.
    for (let i = 0; i < SCRAPE_SLOTS; i++) {
      const slot = this.scrapes[i]!;
      if (slot.uid < 0) continue;
      const slide = this.findSlide(slides, slot.uid);
      const valid = slide !== null && slide.speed >= SCRAPE_STOP_SPEED && this.listenerDistSq(slide.position) <= maxDistSq;
      if (!valid) {
        // Let the last bit of wet friction pitch down in the existing hold, even on a sudden stop.
        if (DevFlags.landingSound && slot.wetPeak > 0 && slot.hold === SCRAPE_HOLD_SECONDS) {
          slot.handle.setPitch(0.62, SCRAPE_HOLD_SECONDS);
          slot.handle.setVolume(0.12, SCRAPE_HOLD_SECONDS);
        }
        slot.hold -= dt;
        if (slot.hold <= 0) this.releaseScrape(slot);
        continue;
      }
      this.driveScrape(slot, slide, scan);
    }

    // 2. On scan ticks, assign nearest sliding ragdolls to any free slots.
    if (!scan || slides.length === 0) return;
    for (let s = 0; s < SCRAPE_SLOTS; s++) {
      const slot = this.scrapes[s]!;
      if (slot.uid >= 0) continue;
      let best: RagdollSlide | null = null;
      let bestD = maxDistSq;
      for (let i = 0; i < slides.length; i++) {
        const cand = slides[i]!;
        if (cand.speed < SCRAPE_START_SPEED || this.isScraping(cand.id)) continue;
        const d = this.listenerDistSq(cand.position);
        if (d < bestD) {
          bestD = d;
          best = cand;
        }
      }
      if (!best) break;
      slot.uid = best.id;
      slot.wetPeak = 0;
      this.driveScrape(slot, best, true);
    }
  }

  private driveScrape(slot: ScrapeSlot, slide: RagdollSlide, scan: boolean): void {
    slot.hold = SCRAPE_HOLD_SECONDS;
    slot.pos.copy(slide.position);
    const wanted = scan ? this.scrapeLoopId(slide) : slot.loopId;
    const t = clamp((slide.speed - SCRAPE_STOP_SPEED) / (SCRAPE_FULL_SPEED - SCRAPE_STOP_SPEED));
    let vol = lerp(0.15, 0.95, t);
    let pitch = lerp(0.82, 1.24, t);
    if (DevFlags.landingSound && slide.wet && slide.material !== 'machine') {
      // At the same speed a fresh nudge should sound lighter than the end of a long skid.
      // Carry the pressure through the wet-to-concrete swap without starting another voice.
      slot.wetPeak = Math.max(slot.wetPeak, slide.speed);
      const slowing = (slot.wetPeak - slide.speed) / Math.max(3, slot.wetPeak);
      pitch *= 1 - 0.22 * slowing;
      // The wet recording has a very quiet attack. Lift short skids, never the full-speed ceiling.
      const lift = wanted === 'ragdoll_scrape_wet_loop' ? 0.26 : 0;
      vol += (1 - t) * (lift + 0.18 * slowing);
    } else slot.wetPeak = 0;
    if (scan && (wanted !== slot.loopId || !slot.handle.alive)) {
      slot.handle.stop(0.12);
      slot.loopId = wanted;
      slot.handle = this.startScrape(wanted, slot.pos, vol, pitch);
      return;
    }
    slot.handle.setPosition(slot.pos);
    slot.handle.setVolume(vol, 0.06);
    slot.handle.setPitch(pitch, 0.06);
  }

  private scrapeLoopId(slide: RagdollSlide): string {
    if (slide.material === 'machine') return 'mech_ragdoll_scrape_loop';
    const surface = this.probeSurface(slide.position);
    if (hardFloor(surface)) return 'ragdoll_scrape_metal_loop';
    if (surface === 'dirt') return 'ragdoll_scrape_dirt_loop';
    if (slide.wet && slide.speed > 2.2) return 'ragdoll_scrape_wet_loop';
    return 'ragdoll_scrape_concrete_loop';
  }

  private startScrape(id: string, position: Vector3, volume: number, pitch: number): LoopHandle {
    const o = this.loopOpts;
    o.position = position;
    o.volume = volume;
    o.pitch = pitch;
    o.fadeIn = DevFlags.landingSound && id === 'ragdoll_scrape_wet_loop' ? 0.03 : 0.08;
    o.localVariation = Gore6.foley;
    return this.audio.startLoop(id, o);
  }

  private findSlide(slides: readonly RagdollSlide[], uid: number): RagdollSlide | null {
    for (let i = 0; i < slides.length; i++) {
      if (slides[i]!.id === uid) return slides[i]!;
    }
    return null;
  }

  private isScraping(uid: number): boolean {
    for (let i = 0; i < SCRAPE_SLOTS; i++) {
      if (this.scrapes[i]!.uid === uid) return true;
    }
    return false;
  }

  private releaseScrape(slot: ScrapeSlot): void {
    slot.handle.stop(0.14);
    slot.handle = DEAD_HANDLE;
    slot.uid = -1;
    slot.loopId = '';
    slot.hold = 0;
  }

  reset(): void {
    this.variation = mulberry32(FOLEY_SEED);
    for (const slot of this.scrapes) if (slot.uid >= 0) this.releaseScrape(slot);
    this.scrapeClock = 0;
    this.fragmentFrame = this.bodyFrame = -1;
    this.landingTokens = LANDING_BURST;
    this.slamTokens = SLAM_BURST;
    this.organTokens = ORGAN_BURST;
    this.bumpTokens = BUMP_BURST;
    this.boneTokens = BONE_BURST;
    this.foleyTokens = FOLEY_BURST;
  }
}
