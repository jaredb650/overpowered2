/** Shape of a weapon's first-person definition, and the per-frame state its animation reads and writes. */
import * as THREE from 'three';
import { clamp } from '../../core/math';
import { POSE_SIZE } from './arms';
import type { Model } from './kit/model';
import type { ModId, SwordLoad, SwordMove } from '../../core/gameplay';

export type Tuple3 = readonly [number, number, number];

/** What a blade met: a body, a body it killed, or something hard (plate, a machine, a wall). */
export type BladeContact = 'flesh' | 'kill' | 'hard';

/** The last shot a guard deflected (Rig.deflect). */
export interface Deflect {
  /** Goes up by one on every deflected shot: a clip compares it with the last it saw. 0 before the first. */
  n: number;
  /** The cut point in view space, metres: x right, y up, -z ahead. */
  x: number;
  y: number;
  z: number;
  /** A parry (a block in the guard's first moments) rather than a plain block. */
  parry: boolean;
}

export interface RecoilSpec {
  /** Peak travel toward the shooter, meters. */
  back: number;
  /** Peak lift, meters. */
  lift: number;
  /** Peak muzzle climb, radians. */
  pitch: number;
  /** Random yaw and roll ranges, radians. */
  yaw: number;
  roll: number;
  /** Spring stiffness and damping: a high omega is what makes recoil snap instead of float. */
  omega: number;
  zeta: number;
}

export interface HandBind {
  socket: string;
  pose: Float32Array;
}

export interface ViewDef {
  id: string;
  model: Model;
  /** Hip position of the model origin in view space, and its rotation. */
  pos: Tuple3;
  rot: Tuple3;
  /**
   * Aim down sights: the point of the sight, in the model's frame, that sits on the eye line when aimed (the tip of the
   * front post, the dot of a reflex sight), and how far in front of the eye it sits, meters. Unset: the gun has no ADS pose.
   */
  sight?: Tuple3;
  /** The rear sight, for iron sights: the gun is pitched so it lines up with `sight`. Unset on an optic: level. */
  rear?: Tuple3;
  relief?: number;
  /** A scoped gun's eyepiece, off its middle: the scope coming up brings it onto the eye line. Unset: the gun's middle. */
  scopeEye?: Tuple3;
  /** An offset sight used only while a launcher is raised with its sight mount fitted. */
  launcherSight?: ModLook & { requires: ModId };
  recoil: RecoilSpec;
  right: HandBind | null;
  left: HandBind | null;
  /** Per-frame: moves parts, adds to `a.gun`, and steers the hands. */
  animate(a: Anim): void;
  /** Redraws readouts. Called only when the ammo count or charge bucket changes. */
  readout?(a: Anim): void;
  /** Heat added per shot at strength 1. */
  heatPerShot?: number;
  /** Radians per second at full charge, for spinning barrels. */
  spinMax?: number;
  /** What each weapon mod (src/weapons/mods.ts) looks like on this gun while it is fitted. */
  mods?: Partial<Record<ModId, ModLook>>;
  /** A part (flip-up irons) shown only while none of `mods` that brings a sight is fitted. */
  irons?: string;
  /**
   * A blade's drag when it meets something (Rig.contact): for each kind of contact, the share of normal speed the move slows
   * to and for how many milliseconds; the move then catches up so it still ends on time. Unset: a contact changes nothing.
   */
  drag?: Partial<Record<BladeContact, readonly [number, number]>>;
  /**
   * A blade lying along -Z in the model: the z of its tip, in the model's frame. With it the rig hides `Anim.sink` metres of
   * blade back from the tip across every finish. Unset: nothing is hidden.
   */
  bladeTip?: number;
  /** Optional multi-mod pose hook run after `dressModel` / `dressMods` (e.g. Tacker stock extended vs retracted & foregrip fold). */
  dress?: (root: THREE.Object3D, mods: ReadonlySet<ModId> | null | undefined) => void;
}

/** Whether `def` shows its `irons` with `fitted` on: no optic among them. */
export function ironsUp(def: ViewDef, fitted: ReadonlySet<ModId> | null | undefined): boolean {
  for (const id in def.mods) if (def.mods[id as ModId]!.sight && fitted?.has(id as ModId)) return false;
  return true;
}

/**
 * The sight point of the fitted sight mod `fit` once the other fitted mods have moved its part, or undefined if none does.
 * A mod that carries a sight is aimed by a fixed point in the model; a second mod that moves the sight's part (to a taller
 * slide, a longer rail) moves that point by the same amount.
 */
export function movedSight(def: ViewDef, fit: ModLook, fitted: ReadonlySet<ModId> | null | undefined): Tuple3 | undefined {
  const base = fit.sight;
  if (!base || !fitted || !def.mods) return undefined;
  let x = 0, y = 0, z = 0, moved = false;
  for (const id in def.mods) {
    if (!fitted.has(id as ModId)) continue;
    const look = def.mods[id as ModId]!;
    if (look.moves && look.moves.part === fit.part) { z += look.moves.z; moved = true; }
    if (look.alsoMoves) {
      for (const mv of look.alsoMoves) {
        if (mv.part !== fit.part) continue;
        x += mv.x ?? 0; y += mv.y ?? 0; z += mv.z ?? 0;
        moved = true;
      }
    }
  }
  return moved ? [base[0] + x, base[1] + y, base[2] + z] : undefined;
}

/** A fitted mod on the gun: its part (hidden until fitted), and the sight or muzzle it puts in place of the gun's own. */
export interface ModLook {
  part: string;
  /** Part(s) of the gun's own that the mod takes the place of, hidden while it is fitted: e.g. the Trommel's six barrels or Ultramag's stock slide & barrel. */
  hides?: string | readonly string[];
  /** A second part (or parts) shown with it, on other moving/nested parts of the gun than `part`: e.g. the Deuce's quad breech or Awl .50 Cal barrel/bolt/mag kit. */
  also?: string | readonly string[];
  /** Another part this mod moves along the bore while fitted, metres (+ is back): the Gimlet's short barrel brings its can back. */
  moves?: { readonly part: string; readonly z: number };
  /**
   * Additional parts shifted in X/Y/Z while this mod is fitted (e.g. shifting a side laser onto a sawed-off clamp or heavy shroud).
   * Moving the part of another mod's sight moves that sight's aim point with it (`movedSight`).
   */
  alsoMoves?: readonly { readonly part: string; readonly x?: number; readonly y?: number; readonly z?: number }[];
  /** Replace `sight`, `rear` (null for an optic: level) and `relief` while fitted. */
  sight?: Tuple3;
  rear?: Tuple3 | null;
  relief?: number;
  /** The socket the flash and tracers leave from while fitted. */
  muzzle?: string;
  /** Times the recoil spring's muzzle climb while fitted: a compensator's ports. */
  flip?: number;
  /** A laser module's emitter, a socket facing down the bore: while fitted a visible beam leaves it (viewmodels/lam.ts). */
  laser?: string;
  /** Optional laser beam & dot reach in metres; unset uses LAM.range (40 m). */
  laserRange?: number;
  /**
   * A part of the optic hidden once the gun is up at the eye (past `INNER_AT` of the aim): a magnified sight's tube and
   * objective, which would show through its eyepiece as a tunnel. Aimed, the eyepiece frames the picture and nothing else.
   */
  inner?: string;
  /** A magnified optic's eyepiece: a socket at the middle of its back glass and its clear radius. See VmUniforms.uScope. */
  eye?: { readonly socket: string; readonly radius: number };
  /** Multiplies `ViewDef.spinMax` and its spin-up ramp rate while fitted (the Trommel's overdrive motor). */
  spinScale?: number;
  /** Part(s) shown only on resting/studio clones (shop turntable, inspect) when fitted, always hidden in first-person view. */
  studioOnly?: string | readonly string[];
}

const MAX_STEPS = 10;

/**
 * Where one hand wants to be this frame. Clips queue steps instead of resolving immediately, because a socket can
 * sit on a part the same clip is still moving; the rig resolves them once the part matrices are final.
 */
export class HandCtl {
  /** Current base socket; null hides the arm. */
  base: string | null = null;
  readonly names: string[] = new Array<string>(MAX_STEPS).fill('');
  readonly weights = new Float32Array(MAX_STEPS);
  steps = 0;
  readonly pose = new Float32Array(POSE_SIZE);
  /** Extra offset applied after resolving, in view space. */
  readonly nudge = new THREE.Vector3();
  /** How closely the elbow follows the knuckle line, beyond normal wrist relief. */
  alignForearm = 0;
  /** Lift the sleeve anchor in metres as the shoulder turns into a strike. */
  shoulderLift = 0;
  /** Multiplies the finger-blend speed. Fast snaps for grabs. */
  fingerRate = 28;
  /** Trigger finger pull 0..1. */
  trigger = 0;

  begin(bind: HandBind | null): void {
    this.base = bind ? bind.socket : null;
    this.steps = 0;
    this.nudge.set(0, 0, 0);
    this.alignForearm = this.shoulderLift = 0;
    this.trigger = 0;
    this.fingerRate = 28;
    if (bind) this.pose.set(bind.pose);
  }

  /** Blends toward a socket. Later calls win, so a clip reads as a sequence of moves. */
  to(socket: string, w: number): this {
    if (w > 0 && this.steps < MAX_STEPS) {
      this.names[this.steps] = socket;
      this.weights[this.steps++] = clamp(w);
    }
    return this;
  }

  shape(pose: Float32Array, w: number): this {
    if (w <= 0) return this;
    const k = clamp(w);
    for (let i = 0; i < POSE_SIZE; i++) this.pose[i] = this.pose[i]! + (pose[i]! - this.pose[i]!) * k;
    return this;
  }
}

export class Anim {
  dt = 0;
  time = 0;
  /** Seconds since the last shot. Large when the gun has not fired. */
  sinceFire = 99;
  /** Seconds since a deferred bolt cycle began, or -1 when driven directly by `sinceFire`. */
  sinceCycle = -1;
  /** Counts shots since equip; drives anything that indexes, like cylinder rotation. */
  shots = 0;
  /** Strength of the last shot. */
  strength = 1;
  /** 0..1 through the reload, or -1. */
  reload = -1;
  /** Seconds the reload was given. */
  reloadSeconds = 1;
  /** Exact shell count for shell-by-shell shotgun reloads, or 0 to use a clip's static beats. */
  reloadShells = 0;
  /** True when a shell-by-shell reload began from an empty magazine and ends with a rack. */
  reloadFromEmpty = false;
  /** Fraction of the reload before the first shell begins fetching. */
  reloadStart = 0;
  /** Fraction of the reload per individual shell insertion. */
  reloadStep = 0;
  /** 0..1 through the draw; 1 when settled. */
  draw = 1;
  /** Seconds since the draw finished. */
  sinceDraw = 99;
  charge = 0;
  /** Linear progress into the Furrow melee stance. */
  bayonet = 0;
  /** Accumulated spin angle, radians. */
  spin = 0;
  /** Current spin rate, radians per second. */
  spinRate = 0;
  mag = 0;
  magSize = 1;
  reserve = 0;
  /** Sustained-fire heat, 0..1. */
  heat = 0;
  /** Current sword move, or null. */
  swing: SwordMove | null = null;
  /** The heavy being loaded while `swing === 'load'`. */
  load: SwordLoad | null = null;
  /** 0..1 through the move, then past 1 while it recovers. */
  swingP = 0;
  swingSeconds = 0.25;
  /** Seconds a finished move takes to ease back to guard. */
  recover = 0.16;
  /** 0..1 through a parry reaction, or -1. */
  parry = -1;
  parrySeconds = 0.16;
  /** 0..1 glow on the sword, separate from gun heat. */
  bladeHeat = 0;
  /** Blood left on the Claymore during the cosmetic twirl. */
  flipBlood = 0;
  /** 0..1 heavy release charge propagated from Melee.releaseHeavy for distinct charged blade motion VFX. */
  heavyCharge = 0;
  /** Share of the move before its blow lands, 0 to 1 (Rig.swing's `impact`). 0: on the click. */
  impact = 0;
  /** Seconds since the blade met something in this move (Rig.contact), or -1. */
  contact = -1;
  /** What it met. Meaningful while `contact` >= 0. */
  contactKind: BladeContact = 'flesh';
  /** The last deflected shot (Rig.deflect). */
  readonly deflect: Deflect = { n: 0, x: 0, y: 0, z: -0.6, parry: false };
  /** Metres of blade hidden, back from the tip (Rig.setSink): the part inside a body or the floor. 0 hides nothing. */
  sink = 0;
  /** The victim also masks the viewmodel wherever their silhouettes overlap. */
  stabDepth = false;
  /** Additive transform around the model origin, written by the clip. */
  readonly gunP = new THREE.Vector3();
  readonly gunR = new THREE.Vector3();
  readonly left = new HandCtl();
  readonly right = new HandCtl();
  parts: Record<string, THREE.Group> = {};
  model: Model | null = null;
  /** Horizontal player speed. */
  speed = 0;
  /** Weapon mods fitted now (src/weapons/mods.ts), for a clip that dresses itself by them. */
  mods: ReadonlySet<ModId> | null = null;
  /** The gun's second barrel is in use: the Gimlet's launcher is up. */
  alt = false;
  /** The Gaff: 0 its spear loaded to 1 its grapple hook, eased by the rig as the mode changes. */
  hook = 0;
  /** Rounds in that second barrel's own magazine while it is up (`mag` stays the gun's own), -1 while it is not. */
  altMag = -1;
  /** The SPRIG's Auto Sear: 0 to 1 as full auto's cone opens (weapons.searLevel), for the full-auto spasm. 0 on every other gun. */
  frenzy = 0;
  /** The satchel's IED: 0 to 1 as one is pressed into place, and its phone, 0 shut, 1 open, 2 antenna out, 3 rung (weapons.iedPhone). */
  plant = 0;
  phone = 0;
  /** 0 to 1 as the sights come up to the eye, so a clip can hold still what would spoil the sight picture. */
  aim = 0;
  /**
   * The Autoraffica's smart aim (weapons.smartAim), eased by the rig: `smart` 0 to 1 while it is on, `lock` 0 to 1 while a head
   * is locked, and the head's bearing off the view's centre, radians: `lockYaw` to the left, `lockPitch` up.
   */
  smart = 0;
  lock = 0;
  lockYaw = 0;
  lockPitch = 0;

  /** Model-space end of exposed steel. The silhouette mask is independent of blade penetration. */
  bladeCut(tip: number | undefined): number | null {
    return tip !== undefined && this.sink > 0 ? tip + this.sink : null;
  }

  /** The weapon's glow material. */
  glow(name: string, level: number): void {
    const m = this.model!.glows[name];
    if (!m) return;
    m.color.copy(m.userData.base as THREE.Color).multiplyScalar(level);
  }
}
