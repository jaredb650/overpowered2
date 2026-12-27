/**
 * Everything the player hears and sees because of movement, except camera motion. All of it reads true velocity
 * from the simulation, never the keys, so running into a wall is silent and a rocket jump sounds fast.
 *
 * One-shots live here. AudioSystem runs the continuous beds itself from player state: speed wind, slide loop,
 * wall-run scrape and the slam fall whistle.
 */
import * as THREE from 'three';
import type { AudioPlayHandle, Ctx, DamageInfo, LoopHandle, PlayOptions, SurfaceKind } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { clamp, lerp, smoothstep } from '../core/math';
import { scatterLanding, scatterStep } from './debrisResponse';
import { ANIM } from './moveAnim';
import type { Player } from './Player';
import { FEEDBACK, MOVE } from './tuning';

const FOOTSTEPS = ['player_footstep1', 'player_footstep2', 'player_footstep3'] as const;
// Wall runs keep the original contacts. The ground uses the recorded surface packs.
const WALL_STEPS: Partial<Record<SurfaceKind, string>> = {
  metal: 'footstep_metal_synth', armor: 'footstep_metal_synth', energy: 'footstep_metal_synth',
  grate: 'footstep_grate_synth', glass: 'footstep_glass_synth', dirt: 'footstep_dirt_synth', lava: 'footstep_dirt_synth',
};
const UP = new THREE.Vector3(0, 1, 0);
/** Jump Jet's nozzles, in the body's frame (metres right, up from the feet, back): either side of the spine, at the waist. */
const JET_NOZZLE = { side: 0.08, up: 1.02, back: 0.3 } as const;
/** Puffs a second from each nozzle. */
const JET_PUFFS = 60;

const MAX_SLAM_TARGETS = 48;
const SLAM_RINGS = [[1.2, 8, 1.4], [2.6, 12, 1.8]] as const;
/** The air assassination's grab-and-slam: one tight ring of dust, and the crack it leaves (metres across). */
const DROP_RING = [1.1, 8, 1.3] as const;
const DROP_CRACK = 3.6;

/** Where a body was blown apart, the floor is wet for a while: steps inside this many metres of it squelch. */
const GIB_WET_RADIUS = 3.5;
const GIB_WET_SECONDS = 6;
/** Height either side of the spot that is the same floor. */
const GIB_WET_HEIGHT = 2;
/** Spots remembered at once. A rocket into a crowd lays several, and the oldest goes first. */
const GIB_SPOTS = 4;
const GIB_STEP_VOLUME = 0.7;

/** The slide's scrape sounds only on the ground: seconds off it before it fades (bumps and stairs lose it for a frame or two). */
const SLIDE_AIR_GRACE = 0.07;
/** Its fade-out when the body leaves the floor. */
const SLIDE_FADE = 0.07;
/** The bracing hand reaches the floor this long into a slide. */
const SLIDE_HAND_DELAY = 0.1;

export class MovementFeedback {
  private lastStride = 0;
  private trailDistance = 0;
  private wasGrounded = true;
  private wallPlantT = -1;
  private wallSlipped = false;
  private wasMantling = false;
  private wasVaulting = false;
  private wasHanging = false;
  private wasPeeking = false;
  private wasPiping = false;
  private wasPipeSliding = false;
  private wasDropping = false;
  private jumpedFrame = false;
  /** Last wall-climb pull index fired (`0..climbSteps-1`), or `-1` when not climbing. */
  private climbStep = -1;
  /** Metres shimmied, and climbed up a pipe, since the last scuff. */
  private shimmyDist = 0;
  private pipeDist = 0;
  private pipeOrbitRad = 0;
  private lastPipeNx = 0;
  private lastPipeNz = 0;
  /** Seconds spent sliding down a pipe continuously, so micro-taps do not fire a stop thud. */
  private pipeSlideTime = 0;
  private sinceJump = 9;
  private unsub: (() => void)[] = [];
  private readonly feet = new THREE.Vector3();
  private readonly along = new THREE.Vector3();
  private readonly wallNormal = new THREE.Vector3();
  private readonly slamHits: EnemyInstance[] = [];
  private readonly gibs = Array.from({ length: GIB_SPOTS }, () => ({ at: new THREE.Vector3(), until: -1 }));
  private nextGib = 0;
  private jetLoop: LoopHandle | null = null;
  /** The slide scrape, while it plays; `slideOn` is a slide in progress (it can be in the air, then the scrape is stopped). */
  private slideVoice: AudioPlayHandle | null = null;
  private slideOn = false;
  private slideAirT = 0;
  private slideHandT = -1;
  /** A slide ended on the ground: the skid is judged next frame, once a jump or a dash has had its say. */
  private slideStopPending = false;
  private clingLoop: LoopHandle | null = null;
  private clingVol = -1;
  private clingPitch = -1;
  private pipeSlideLoop: LoopHandle | null = null;
  private pipeSlideVol = -1;
  private pipeSlidePitch = -1;
  private jetPuffT = 0;
  private readonly jetAt = new THREE.Vector3();
  private readonly jetDir = new THREE.Vector3();
  private readonly slamDamage: DamageInfo = {
    amount: 0, type: 'crush', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 0, source: 'slam',
  };
  private readonly stepOpts: PlayOptions = { volume: 1, pitch: 1, pitchJitter: 0.08 };
  private readonly squelchOpts: PlayOptions = { volume: 1, pitch: 1.12, pitchJitter: 0.12 };
  private readonly filmStep: PlayOptions = { pitchJitter: 0 };
  private wetStepAt = -Infinity;
  private inExecution = false;

  constructor(private readonly ctx: Ctx, private readonly player: Player) {}

  init(): void {
    const { events, audio, render, fx } = this.ctx;
    const p = this.player;
    this.unsub.push(
      events.on('player:jumped', e => {
        this.sinceJump = 0;
        this.jumpedFrame = true;
        if (e.bounce) audio.play('slam_bounce');
        else if (e.spring || e.enemy) {
          audio.play('parkour_springboard', { volume: FEEDBACK.jumpVolume, pitchJitter: 0.05 });
        } else if (e.ledge) {
          const pitch = e.ledge === 'up' ? 1.06 : e.ledge === 'side' ? 1 : 0.94;
          audio.play('parkour_ledge_leap', { volume: FEEDBACK.jumpVolume, pitch, pitchJitter: 0.05 });
        } else if (e.perch) {
          audio.play('parkour_ledge_leap', { volume: FEEDBACK.jumpVolume, pitch: 1.02, pitchJitter: 0.05 });
        } else if (e.pipe) {
          audio.play('parkour_pipe_kickoff', { volume: FEEDBACK.jumpVolume, pitchJitter: 0.05 });
        } else if (e.wall) {
          audio.play('wall_kick');
          this.body('boot_scuff_synth', { volume: FEEDBACK.bodyVolume, pitch: 1.15, pitchJitter: 0.08 });
        } else if (e.double) {
          audio.play('double_jump');
          this.body('gear_rustle', { volume: FEEDBACK.bodyVolume, pitchJitter: 0.1 });
        } else if (this.slideStopPending) {
          audio.play('slide_jump', { volume: FEEDBACK.jumpVolume, pitchJitter: 0.05 });
        } else audio.play('player_jump', { volume: FEEDBACK.jumpVolume, pitchJitter: 0.05 });
      }),
      events.on('player:landed', e => {
        // A slam has already sounded its own impact on this tick.
        if (e.slam) return;
        const k = clamp(e.impact / FEEDBACK.landLoudAt, 0.2, 1) * (e.roll ? 0.45 : 1);
        // Rolled out of, there is no thud: the shoulder takes it, and the roll has sounds of its own.
        audio.play(e.impact > FEEDBACK.hardLanding && !e.roll ? 'land_hard' : 'player_land', {
          volume: FEEDBACK.landVolume * k, pitch: 1.08 - 0.25 * k, pitchJitter: 0.05,
        });
        if (e.impact > FEEDBACK.landDust) {
          fx.dust(p.position, UP, 0.5 + k);
          scatterLanding(this.ctx, p.position, e.impact);
        }
        if (e.impact > FEEDBACK.hardLanding && !e.roll) this.body('gear_rustle', { volume: FEEDBACK.bodyVolume * k, pitch: 0.9, pitchJitter: 0.1 });
      }),
      events.on('player:dashed', e => {
        audio.play('dash');
        render.post.radialBlur(0.3, 0.16);
        fx.dashStreaks(p.eye, e.dir);
      }),
      events.on('execution:start', () => { this.inExecution = true; }),
      events.on('execution:end', () => { this.inExecution = false; }),
      events.on('player:wetStep', e => {
        // The old nearby gib cue already owns that step. The residue
        // follows the boot beyond its radius and past the initial splash.
        const now = this.ctx.time.elapsed;
        if (!p.grounded || !p.alive || p.wallRunning || p.speed < 0.2 || this.inExecution ||
            this.ctx.time.paused || now < this.wetStepAt || (!e.sliding && this.onGore())) return;
        const load = clamp(e.load);
        if (!(load > 0.07)) return;
        this.wetStepAt = now + 0.108;
        const k = clamp(p.speed / MOVE.runSpeed, 0.3, 1.2);
        const o = this.filmStep;
        o.volume = k * (e.sliding ? 0.84 : p.crouched ? 0.34 : 0.68) * load * (e.inPool ? 1 : 0.68);
        o.variant = (e.inPool ? 0 : 2) + (e.left ? 1 : 0);
        o.pitch = (e.sliding ? 0.87 : 1.26 - 0.22 * load) + (e.left ? 0.04 : 0);
        o.duration = e.sliding ? 0.32 : 0.055 + 0.12 * load;
        o.delay = e.inPool ? 0 : 0.026;
        audio.play('wet_squelch', o);
      }),
      events.on('player:slide', e => {
        if (e.active) {
          audio.play('slide_start');
          this.slideOn = true;
          this.slideStopPending = false;
          this.slideAirT = 0;
          this.slideHandT = SLIDE_HAND_DELAY;
          if (p.grounded) this.startSlideScrape();
        } else {
          this.slideOn = false;
          this.slideHandT = -1;
          // A jump or a dash ends the slide while the feet are still down for this call: wait for the frame to say which.
          this.slideStopPending = p.grounded;
          // Over is over, standing up included: the recording is longer than most slides.
          this.stopSlideScrape();
        }
      }),
      events.on('game:state', e => {
        if (e.to === 'menu' || e.to === 'gameover') this.silenceSlide();
      }),
      events.on('player:wallrun', e => {
        this.wallSlipped = false;
        this.wallPlantT = e.active ? (p.wallSide > 0 ? ANIM.handoff * 0.85 : 0.09) : -1;
        if (e.active) audio.play('wallrun_start');
      }),
      events.on('player:mantle', e => {
        const load = clamp(e.height / MOVE.mantleReach);
        audio.play('mantle', { pitch: 1.2 - 0.27 * load });
        const delay = 0.035 + (p.moveAnim?.swap ?? 0) * ANIM.gripReturn;
        this.body('hand_plant', { volume: FEEDBACK.bodyVolume * (0.65 + 0.35 * load), pitchJitter: 0.08, delay });
      }),
      events.on('player:vault', e => {
        // The vault is a move of its own with its own switch, so its sound stays when the body layer is off.
        audio.play('vault_over', { volume: FEEDBACK.bodyVolume, pitchJitter: 0.05 });
        this.body('hand_plant', { volume: FEEDBACK.bodyVolume, pitch: 0.92, pitchJitter: 0.08, delay: Math.min(0.07, e.seconds * 0.28) });
      }),
      events.on('player:roll', e => {
        // Gloves down, the kit over the shoulder, and the boots under him again.
        const v = FEEDBACK.bodyVolume;
        const k = clamp(e.impact / 22, 0.45, 1);
        audio.play('gear_rustle', { volume: v * (0.7 + 0.3 * k), pitch: 0.86, pitchJitter: 0.06 });
        this.body('hand_plant', { volume: v * k, pitch: 0.9, pitchJitter: 0.08, delay: 0.02 });
        this.body('hand_plant', { volume: v * 0.7 * k, pitch: 0.74, pitchJitter: 0.08, delay: e.seconds * 0.34 });
        this.body('boot_scuff', { volume: v, pitch: 0.94, pitchJitter: 0.08, delay: e.seconds * 0.82 });
        render.post.radialBlur(0.16 + 0.14 * k, e.seconds * 0.8);
        fx.dust(p.position, UP, 0.7 + k);
        scatterLanding(this.ctx, p.position, Math.min(e.impact, 14));
      }),
      events.on('player:lip', e => {
        // Swinging out round something overhead by the hands: a glove shifts on the edge of it.
        if (e.wall && e.out > 0.12) this.body('parkour_ledge_shimmy', { volume: FEEDBACK.bodyVolume, pitch: 1.08, pitchJitter: 0.06 });
      }),
      events.on('player:perch', e => {
        if (e.active) {
          audio.play('player_land', { volume: 0.35, pitch: 1.2, pitchJitter: 0.05 });
          this.body('hand_plant', { volume: FEEDBACK.bodyVolume * 0.7, pitch: 1.12, pitchJitter: 0.06, delay: 0.05 });
        }
      }),
      events.on('player:wallcorner', () => {
        audio.play('boot_scuff_synth', { volume: FEEDBACK.bodyVolume, pitch: 1.05, pitchJitter: 0.08 });
      }),
      events.on('player:slamstart', () => {
        // Air assassination plays its own dive tip-in (`parkour_drop_dive`) instead of the ground-slam start whoosh.
        if (!p.dropAssassinating) audio.play('slam_start');
      }),
      events.on('player:slam', e => {
        const k = clamp(e.impact / FEEDBACK.slamFullAt, 0.3, 1);
        audio.play('slam_impact', { volume: 0.6 + 0.4 * k, pitch: e.big ? 0.72 : 1 });
        this.body('hand_plant', { volume: FEEDBACK.bodyVolume, pitch: 0.8, delay: 0.06 });
        render.post.radialBlur(0.45 * k, 0.25);
        render.post.chromatic(0.5 * k, 0.2);
        fx.slam(e.position, e.big ? 1.6 : k);
        if (e.big) this.groundImpact(e.position);
        this.ctx.physics.radialImpulse(e.position, e.radius, 30 * k * (e.big ? FEEDBACK.bigSlamDamage : 1));
        this.slamEnemies(e.position, e.radius, k, e.big === true);
      }),
      events.on('player:dropkill', e => this.dropKill(e.kind, e.position)),
      events.on('player:damaged', e => {
        audio.play(e.amount >= 35 ? 'player_hurt_heavy' : 'player_hurt', { unaffectedByTime: true });
        audio.play('enemy_hit', { volume: 0.5, unaffectedByTime: true });
        if (e.from) {
          const dx = e.from.x - p.position.x;
          const dz = e.from.z - p.position.z;
          // Clockwise from straight ahead, relative to where the player looks.
          render.post.damageDirection(Math.atan2(dx, -dz) + p.yaw, clamp(e.amount / 40, 0.3, 1));
        }
      }),
      events.on('player:died', () => {
        this.silenceSlide();
        this.stopLoops();
        audio.play('player_death', { unaffectedByTime: true });
      }),
      events.on('game:state', e => {
        if (e.to === 'menu' || e.to === 'gameover') this.stopLoops();
      }),
      events.on('enemy:killed', e => {
        if (!e.gibbed || e.enemy.machine) return;
        const spot = this.gibs[this.nextGib]!;
        this.nextGib = (this.nextGib + 1) % GIB_SPOTS;
        spot.at.copy(e.enemy.center);
        spot.until = this.ctx.time.elapsed + GIB_WET_SECONDS;
      }),
    );
  }

  update(dt: number): void {
    const { render } = this.ctx;
    const p = this.player;

    const foot = Math.floor(p.stridePhase);
    if (foot !== this.lastStride) {
      this.lastStride = foot;
      if (p.grounded || p.wallRunning) this.footstep();
    }

    this.slideSounds(dt);
    this.bodySounds(dt);
    this.jet(dt);
    render.post.setSpeed(smoothstep(FEEDBACK.speedLinesFrom, FEEDBACK.speedLinesFull, p.velocity.length()));
    // A Gun Kata charging (contracts/chips.ts) borrows the low-health look: the edges close in and the colour drains with it.
    const focus = (this.ctx.contracts as { chips?: { kataFocus?: number } } | undefined)?.chips?.kataFocus ?? 0;
    render.post.setLowHealth(Math.max(p.alive ? 1 - clamp(p.health / 35) : 1, focus * 0.75));
    if (p.sliding || p.wallRunning) this.trail(dt);
    else this.trailDistance = 0;
  }

  private startSlideScrape(): void {
    const { audio } = this.ctx;
    this.slideVoice?.stop(SLIDE_FADE);
    const o: PlayOptions = { volume: clamp(this.player.velocity.length() / 30, 0.4, 1), pitch: 1.05 };
    this.slideVoice = audio.playTracked ? audio.playTracked('slide_ground', o) : null;
  }

  private stopSlideScrape(): void {
    this.slideVoice?.stop(SLIDE_FADE);
    this.slideVoice = null;
  }

  private silenceSlide(): void {
    this.slideOn = false;
    this.slideStopPending = false;
    this.slideHandT = -1;
    this.stopSlideScrape();
  }

  /** The slide's sounds belong to the floor: the scrape fades when the feet leave it and returns if the same slide lands again. */
  private slideSounds(dt: number): void {
    const p = this.player;
    if (this.slideStopPending) {
      this.slideStopPending = false;
      if (p.grounded && !p.dashing) this.ctx.audio.play('slide_stop');
    }
    if (!this.slideOn) return;
    if (!p.alive || !p.sliding) { this.silenceSlide(); return; }
    if (p.grounded) {
      this.slideAirT = 0;
      if (!this.slideVoice) this.startSlideScrape();
    } else {
      this.slideAirT += dt;
      if (this.slideAirT > SLIDE_AIR_GRACE) this.stopSlideScrape();
    }
    if (this.slideHandT >= 0) {
      this.slideHandT -= dt;
      if (this.slideHandT < 0 && p.grounded) {
        this.body('hand_plant', { volume: FEEDBACK.bodyVolume * 0.6, pitch: 0.86, pitchJitter: 0.08 });
      }
    }
  }

  /** Jump Jet: the thruster loop, a short flame from each nozzle, and a buzz through the view while it burns. */
  private jet(dt: number): void {
    const p = this.player;
    const { audio, camera, fx } = this.ctx;
    // The boost kick's drive burns the jet at full whatever Space says (Kick.ts, Player.jetBoost).
    const boost = p.boosting;
    if (!p.jetting && !boost) {
      if (this.jetLoop) {
        this.jetLoop.stop(0.18);
        this.jetLoop = null;
        audio.play('flame_stop', { volume: 0.3, pitch: 1.5 });
      }
      return;
    }
    const motion = typeof camera.movementMotion === 'number' ? camera.movementMotion : 1;
    if (!this.jetLoop) {
      // The Frame's jets are this loop at 0.55; a pack on a back is smaller and higher.
      this.jetLoop = audio.startLoop('flame_loop', { fadeIn: 0.06, pitch: 1.3, volume: 0.75 });
      audio.play('flame_ignite', { volume: 0.45, pitch: 1.4 });
      camera.kick(-0.008 * motion, 0, 0);
      camera.fovPunch(1.5 * motion, 0.25);
      this.jetPuffT = 0;
    }
    // A dry tank coughs: the pitch sags over the last half second of fuel. The boost roars higher, and shakes harder.
    this.jetLoop.setPitch(boost ? 1.55 : 1.3 - 0.25 * (1 - clamp(p.jetFuel / 0.5)), 0.05);
    camera.addTrauma((boost ? 0.14 : 0.05) * motion);
    this.jetPuffT -= dt;
    if (this.jetPuffT > 0) return;
    this.jetPuffT = 1 / (boost ? JET_PUFFS * 2 : JET_PUFFS);
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
    // Down, a touch back: long enough to show past the feet when the view looks down. The boost blows straight back
    // against the drive.
    if (boost) {
      const vl = p.velocity.length();
      if (vl > 1) this.jetDir.copy(p.velocity).multiplyScalar(-1 / vl);
      else this.jetDir.set(s, -0.3, c).normalize();
    } else this.jetDir.set(s * 0.12, -1, c * 0.12).normalize();
    for (let k = -1; k <= 1; k += 2) {
      const n = JET_NOZZLE;
      this.jetAt.set(p.position.x + s * n.back + c * n.side * k, p.position.y + n.up, p.position.z + c * n.back - s * n.side * k);
      fx.jet?.(this.jetAt, this.jetDir, boost ? 3 : 2);
    }
  }

  /**
   * A hand or a boot on a move. These are the sounds of the first-person body, so `?moveanim=0` silences them with it: a
   * hand that is not shown does not slap a ledge.
   */
  private body(id: string, options: PlayOptions): void {
    if (ANIM.enabled) this.ctx.audio.play(id, options);
  }

  /** Boots at the end of a climb, on the far side of cover, and scuffing off an edge the player walked over. */
  private bodySounds(dt: number): void {
    const p = this.player;
    this.sinceJump += dt;
    if (p.wallRunning && p.alive) {
      if (this.wallPlantT >= 0) {
        this.wallPlantT -= dt;
        if (this.wallPlantT < 0) this.body('hand_plant_synth', { volume: FEEDBACK.bodyVolume * 0.7, pitch: 1.2, pitchJitter: 0.08 });
      }
      if (!this.wallSlipped && p.wallFatigue >= MOVE.wallSlipAt) {
        this.wallSlipped = true;
        this.ctx.audio.play('wallrun_slip', { pitchJitter: 0.04 });
      }
    }
    if (this.wasMantling && !p.mantling && p.alive) this.body('boot_scuff', { volume: FEEDBACK.bodyVolume, pitchJitter: 0.08 });
    if (this.wasVaulting && !p.vaulting && p.alive) this.body('boot_scuff', { volume: FEEDBACK.bodyVolume, pitch: 0.9, pitchJitter: 0.08 });
    const stepped = this.wasGrounded && !p.grounded && !p.mantling && !p.vaulting && !p.dashing && p.alive;
    if (stepped && this.sinceJump > 0.1 && p.velocity.y <= 0.5 && p.speed > 2) {
      this.body('boot_scuff', { volume: FEEDBACK.bodyVolume * 0.7, pitch: 1.1, pitchJitter: 0.1 });
    }
    this.wasGrounded = p.grounded;
    this.wasMantling = p.mantling;
    this.wasVaulting = p.vaulting;
    this.ledgeAndPipe(dt);
  }

  /** Wall climb pulls, cling slide loop, ledge grab/peek/shimmy/release, pipe grab/climb/orbit/slide/stop, and dive tip-in. */
  private ledgeAndPipe(dt: number): void {
    const { audio } = this.ctx;
    const p = this.player;
    const v = FEEDBACK.bodyVolume;

    // 1. Wall climb: 3 hand/boot slaps across climbProgress 0..1.
    if (p.climbing && p.alive) {
      const step = Math.min(MOVE.climbSteps - 1, Math.floor(p.climbProgress * MOVE.climbSteps));
      if (step !== this.climbStep) {
        this.climbStep = step;
        this.body('parkour_wall_climb', { volume: v, pitch: 0.96 + step * 0.05, pitchJitter: 0.06 });
      }
    } else {
      this.climbStep = -1;
    }

    // 2. Wall cling slide: seamless friction loop following downward slide speed.
    if (p.clinging && p.alive) {
      const sp = clamp((-p.velocity.y - MOVE.clingSlideStart) / Math.max(0.1, MOVE.clingSlideMax - MOVE.clingSlideStart), 0, 1);
      const vol = 0.72 + 0.28 * sp;
      const pitch = 0.92 + 0.2 * sp;
      if (!this.clingLoop || !this.clingLoop.alive) {
        this.clingLoop = audio.startLoop('parkour_wall_cling_loop', { fadeIn: 0.05, volume: vol, pitch });
        this.clingVol = vol;
        this.clingPitch = pitch;
      } else {
        if (Math.abs(vol - this.clingVol) > 0.01) {
          this.clingVol = vol;
          this.clingLoop.setVolume(vol, 0.05);
        }
        if (Math.abs(pitch - this.clingPitch) > 0.008) {
          this.clingPitch = pitch;
          this.clingLoop.setPitch(pitch, 0.05);
        }
      }
    } else if (this.clingLoop) {
      this.clingLoop.stop(0.08);
      this.clingLoop = null;
      this.clingVol = this.clingPitch = -1;
    }

    // 3. Ledge grab, shimmy, peek up/duck, and plain release.
    if (p.hanging && !this.wasHanging) this.body('parkour_ledge_grab', { volume: v, pitchJitter: 0.05 });
    if (this.wasHanging && !p.hanging && p.alive && !p.mantling && !p.dashing && !p.dropAssassinating && !this.jumpedFrame) {
      this.body('parkour_ledge_release', { volume: v, pitchJitter: 0.06 });
    }
    this.shimmyDist = p.hanging ? this.shimmyDist + Math.abs(p.hangShimmy) * dt : 0;
    if (this.shimmyDist >= ANIM.shimmyStroke) {
      this.shimmyDist %= ANIM.shimmyStroke;
      this.body('parkour_ledge_shimmy', { volume: v, pitchJitter: 0.08 });
    }
    if (p.hanging && p.alive) {
      if (!this.wasPeeking && p.peekAmount > 0.35) {
        this.wasPeeking = true;
        this.body('parkour_ledge_peek', { volume: v, pitch: 1.06, pitchJitter: 0.05 });
      } else if (this.wasPeeking && p.peekAmount < 0.25) {
        this.wasPeeking = false;
        this.body('parkour_ledge_peek', { volume: v * 0.85, pitch: 0.86, pitchJitter: 0.05 });
      }
    } else {
      this.wasPeeking = false;
    }

    // 4. Pipe/column grab, climb pulls, orbit shifts, and downward slide loop + stop.
    if (p.pipeClimbing && !this.wasPiping) {
      this.body('parkour_pipe_grab', { volume: v, pitchJitter: 0.05 });
      this.lastPipeNx = p.pipeNormal.x;
      this.lastPipeNz = p.pipeNormal.z;
      this.pipeOrbitRad = 0;
    } else if (p.pipeClimbing) {
      const nx = p.pipeNormal.x;
      const nz = p.pipeNormal.z;
      const dAng = Math.abs(Math.atan2(this.lastPipeNx * nz - this.lastPipeNz * nx, this.lastPipeNx * nx + this.lastPipeNz * nz));
      this.lastPipeNx = nx;
      this.lastPipeNz = nz;
      if (Math.abs(p.pipeVy) < 0.5) {
        this.pipeOrbitRad += dAng;
        if (this.pipeOrbitRad > 1.25) {
          this.pipeOrbitRad %= 1.25;
          this.body('parkour_pipe_climb', { volume: v * 0.65, pitch: 0.94, pitchJitter: 0.08 });
        }
      } else {
        this.pipeOrbitRad = 0;
      }
    } else {
      this.pipeOrbitRad = 0;
    }
    this.pipeDist = p.pipeClimbing && p.pipeVy > 0 ? this.pipeDist + p.pipeVy * dt : 0;
    if (this.pipeDist >= ANIM.pipeStroke) {
      this.pipeDist %= ANIM.pipeStroke;
      this.body('parkour_pipe_climb', { volume: v, pitchJitter: 0.08 });
    }
    const pipeSliding = p.pipeClimbing && p.pipeVy < -0.5 && p.alive;
    if (pipeSliding) {
      this.pipeSlideTime += dt;
      const sp = clamp((-p.pipeVy - MOVE.pipeSlideSpeed) / Math.max(0.1, MOVE.pipeFastSlide - MOVE.pipeSlideSpeed), 0, 1);
      const vol = 0.58 + 0.42 * sp;
      const pitch = 0.84 + 0.4 * sp;
      if (!this.pipeSlideLoop || !this.pipeSlideLoop.alive) {
        this.pipeSlideLoop = audio.startLoop('parkour_pipe_slide_loop', { fadeIn: 0.04, volume: vol, pitch });
        this.pipeSlideVol = vol;
        this.pipeSlidePitch = pitch;
      } else {
        if (Math.abs(vol - this.pipeSlideVol) > 0.01) {
          this.pipeSlideVol = vol;
          this.pipeSlideLoop.setVolume(vol, 0.04);
        }
        if (Math.abs(pitch - this.pipeSlidePitch) > 0.008) {
          this.pipeSlidePitch = pitch;
          this.pipeSlideLoop.setPitch(pitch, 0.04);
        }
      }
    } else {
      if (this.pipeSlideLoop) {
        this.pipeSlideLoop.stop(0.06);
        this.pipeSlideLoop = null;
        this.pipeSlideVol = this.pipeSlidePitch = -1;
      }
      if (this.wasPipeSliding && this.pipeSlideTime >= 0.08 && p.alive && !p.dashing && !this.jumpedFrame) {
        audio.play('parkour_pipe_slide_stop', { volume: 1, pitchJitter: 0.05 });
      }
      this.pipeSlideTime = 0;
    }

    // 5. Air assassination dive tip-in.
    if (p.dropAssassinating && !this.wasDropping) {
      audio.play('parkour_drop_dive', { volume: 1, pitchJitter: 0.05 });
    }

    this.wasDropping = p.dropAssassinating;
    this.wasHanging = p.hanging;
    this.wasPiping = p.pipeClimbing;
    this.wasPipeSliding = pipeSliding;
    this.jumpedFrame = false;
  }

  /** Stops every continuous movement loop owned by MovementFeedback (death, menu, gameover, reset). */
  private stopLoops(): void {
    if (this.jetLoop) {
      this.jetLoop.stop(0.1);
      this.jetLoop = null;
    }
    if (this.clingLoop) {
      this.clingLoop.stop(0.08);
      this.clingLoop = null;
      this.clingVol = this.clingPitch = -1;
    }
    if (this.pipeSlideLoop) {
      this.pipeSlideLoop.stop(0.06);
      this.pipeSlideLoop = null;
      this.pipeSlideVol = this.pipeSlidePitch = -1;
    }
  }

  /** Dust under a slide and sparks along a wall, spaced by distance so they stay even at any speed. */
  private trail(dt: number): void {
    const { fx } = this.ctx;
    const p = this.player;
    const speed = p.speed;
    this.trailDistance += speed * dt;
    const every = p.sliding ? FEEDBACK.slideDustEvery : FEEDBACK.wallSparksEvery;
    if (this.trailDistance < every) return;
    this.trailDistance = 0;
    if (p.sliding) {
      fx.dust(p.position, UP, clamp(speed / 30, 0.4, 1));
      if (p.grounded) scatterStep(this.ctx, p.position, speed, true);
      return;
    }
    const inv = speed > 0.1 ? 1 / speed : 0;
    this.along.set(p.velocity.x * inv, 0, p.velocity.z * inv);
    this.wallNormal.copy(p.wallNormal);
    this.feet.copy(p.position).addScaledVector(this.wallNormal, -0.45);
    this.feet.y += 0.3;
    fx.wallSparks(this.feet, this.wallNormal, this.along);
  }

  /**
   * A big slam's ground impact, not an explosion: a deep thud and the second fist landing, a ring of dust rolling out,
   * floor thrown up in chips and a wide crack. Nothing burns.
   */
  private groundImpact(at: THREE.Vector3): void {
    const { audio, fx, render } = this.ctx;
    audio.play('land_hard', { volume: 1, pitch: 0.62 });
    this.body('hand_plant', { volume: FEEDBACK.bodyVolume, pitch: 0.7, delay: 0.03 });
    for (let r = 0; r < SLAM_RINGS.length; r++) {
      const [ring, count, scale] = SLAM_RINGS[r]!;
      for (let i = 0; i < count; i++) {
        const a = ((i + (ring > 2 ? 0.5 : 0)) / count) * Math.PI * 2;
        this.feet.set(at.x + Math.cos(a) * ring, at.y, at.z + Math.sin(a) * ring);
        fx.dust(this.feet, UP, scale);
      }
    }
    fx.chips(at, 0x6f6a63, 14);
    // Stand-in renderers in the tests have no decals.
    render.decals?.add('crack', at, UP, 5.5, Math.random() * Math.PI * 2);
  }

  /**
   * An air assassination's finisher. The blade: a violent downward plunge and a puff of dust, the blood is the body's own.
   * The grab and slam: a body driven into the floor, a ring of dust, chips and a crack. The damage was the Player's; this
   * is what is seen and heard.
   */
  private dropKill(kind: 'blade' | 'slam', at: THREE.Vector3): void {
    const { audio, fx, render } = this.ctx;
    // The camera is still close to the ground throughout the pin. Keep debris
    // out of the view and leave the landing sound and shake to the scene.
    if (this.player.parked) {
      fx.dust(at, UP, 0.55);
      if (kind !== 'slam') return;
    } else if (kind === 'blade') {
      audio.play('parkour_drop_blade', { position: at, volume: 1, pitchJitter: 0.04 });
      fx.dust(at, UP, 0.8);
      render.post.chromatic(0.3, 0.16);
      return;
    } else {
      audio.play('parkour_drop_slam', { position: at, volume: 1, pitchJitter: 0.04 });
      const [ring, count, scale] = DROP_RING;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        this.feet.set(at.x + Math.cos(a) * ring, at.y, at.z + Math.sin(a) * ring);
        fx.dust(this.feet, UP, scale);
      }
      fx.chips(at, 0x6f6a63, 10);
      render.post.radialBlur(0.4, 0.22);
      render.post.chromatic(0.4, 0.18);
    }
    // Stand-in renderers in the tests have no decals.
    render.decals?.add('crack', at, UP, DROP_CRACK, Math.random() * Math.PI * 2);
    this.ctx.physics.radialImpulse(at, MOVE.dropKillShockRadius, 24);
  }

  /** Small or big, damage falls off to the rim. A big slam hits `bigSlamDamage` harder, and throws the inner half off its feet. */
  private slamEnemies(center: THREE.Vector3, radius: number, strength: number, big = false): void {
    // Sandboxes run without an enemy system, and stubs answer with something that is not a count.
    const { enemies } = this.ctx;
    const count = enemies?.query(center, radius, this.slamHits);
    if (typeof count !== 'number') return;
    const d = this.slamDamage;
    const peak = lerp(FEEDBACK.slamDamageMin, FEEDBACK.slamDamageMax, strength) * (big ? FEEDBACK.bigSlamDamage : 1);
    for (let i = 0; i < Math.min(count, MAX_SLAM_TARGETS); i++) {
      const enemy = this.slamHits[i]!;
      const distance = enemy.position.distanceTo(center);
      d.amount = peak * lerp(1, FEEDBACK.slamEdge, clamp(distance / radius));
      d.point.copy(enemy.center);
      const knock = big && distance < radius * 0.5;
      d.dir.copy(enemy.position).sub(center).setY(knock ? 0.6 : 0.4).normalize();
      d.force = knock ? FEEDBACK.bigSlamKnock : FEEDBACK.slamForce * strength;
      enemies.applyDamage(enemy, d);
    }
  }

  private footstep(): void {
    const { audio } = this.ctx;
    const p = this.player;
    const k = clamp(p.speed / MOVE.runSpeed, 0.3, 1.2);
    const options = this.stepOpts;
    options.volume = FEEDBACK.footstepVolume * k * (p.crouched ? 0.5 : 1);
    options.pitch = FEEDBACK.footstepPitch + FEEDBACK.footstepPitchFromSpeed * k + (p.wallRunning ? 0.15 : 0);
    // The first game's trio is the concrete step. Other surfaces use their own sets.
    const surface = p.wallRunning ? p.wallSurface : p.groundSurface;
    if (!surface || surface === 'concrete') audio.playOneOf(FOOTSTEPS, options);
    else if (p.wallRunning && WALL_STEPS[surface]) audio.play(WALL_STEPS[surface], options);
    else audio.play(`footstep_${surface}`, options);
    if (!p.wallRunning && !p.crouched && !p.sliding && p.speed > 4) {
      this.feet.copy(p.position).addScaledVector(p.velocity, 0.024);
      scatterStep(this.ctx, this.feet, p.speed, false);
    }
    if (!p.wallRunning && this.onGore()) {
      this.squelchOpts.volume = options.volume * GIB_STEP_VOLUME;
      audio.play('wet_squelch', this.squelchOpts);
    }
  }

  /** Standing where something was gibbed in the last few seconds. */
  private onGore(): boolean {
    const now = this.ctx.time.elapsed;
    const p = this.player.position;
    for (const g of this.gibs) {
      if (now > g.until || Math.abs(g.at.y - p.y) > GIB_WET_HEIGHT) continue;
      const dx = g.at.x - p.x;
      const dz = g.at.z - p.z;
      if (dx * dx + dz * dz < GIB_WET_RADIUS * GIB_WET_RADIUS) return true;
    }
    return false;
  }

  reset(): void {
    this.wetStepAt = -Infinity;
    this.inExecution = false;
    this.silenceSlide();
    this.stopLoops();
    this.lastStride = Math.floor(this.player.stridePhase);
    this.wasGrounded = true;
    this.wallPlantT = -1;
    this.wallSlipped = false;
    this.sinceJump = 9;
    this.wasMantling = this.wasVaulting = this.wasHanging = this.wasPeeking = this.wasPiping = this.wasPipeSliding = this.wasDropping = false;
    this.jumpedFrame = false;
    this.climbStep = -1;
    this.shimmyDist = this.pipeDist = this.pipeOrbitRad = this.pipeSlideTime = 0;
    this.lastPipeNx = this.lastPipeNz = 0;
    for (const g of this.gibs) g.until = -1;
  }
}
