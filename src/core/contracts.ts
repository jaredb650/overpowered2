/**
 * Cross-system contracts for OVERPOWERED 2.
 *
 * Systems talk to each other through these interfaces and through typed events, never through each
 * other's concrete classes. A system owner may ADD to its own interface. Changing an existing
 * signature means updating every caller.
 */
import type * as THREE from 'three';
import type { Track } from './track';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { EventBus } from './events';
import type { GameTime } from './time';
import type { GoreRegion, RigDef } from '../characters/rig';
import type { CavityHold } from '../gore/cavitation';
import type { SeizeOptions } from '../gore/seize';
import type { FallTip } from '../fx/layers/falls';

// ---------------------------------------------------------------------------------------------
// Shared vocabulary
// ---------------------------------------------------------------------------------------------

export type SurfaceKind = 'concrete' | 'metal' | 'grate' | 'dirt' | 'glass' | 'flesh' | 'armor' | 'energy' | 'lava';

/** What a face is finished with, where that differs from what its collider is to walk on or shoot through. */
export type Finish = 'wood' | 'drywall' | 'stone' | 'plaster' | 'carpet' | 'sheet' | 'electronics' | 'paper' | 'upholstery' | 'car';
export type ImpactSurface = SurfaceKind | Finish;
export type PenetrationFace = 'entry' | 'exit';

export type DamageType =
  | 'bullet' | 'pellet' | 'explosive' | 'melee' | 'slash' | 'fire' | 'shock' | 'crush' | 'true';

/**
 * Newton-seconds a hit pushes with when its `force` is 0. One table, because the living and the dead reading different
 * numbers is how a corpse came to fly further from a bullet than the body it had been.
 */
export const DEFAULT_FORCE: Record<DamageType, number> = {
  bullet: 20, pellet: 30, explosive: 130, melee: 90, slash: 60, fire: 5, shock: 15, crush: 200, true: 10,
};

/**
 * What a killing headshot does to the head (docs/proposals/partial-head-wounds.md): a hole and it stays on, part of it
 * blown away (not built yet, it bursts), burst into pieces, or off whole (a blast's only).
 */
export type HeadOutcome = 'hole' | 'partial' | 'burst' | 'off';
/** Pellets of one blast on one head that count as one very damaging hit, which bursts it. */
export const HEAD_VOLLEY = 4;

/** A point on the skinned model in bind space, or on a rigid piece in that mesh's own space. */
export interface SurfaceImpact {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  /** -1 is skin, -2 a worn helmet, otherwise the index of a fitted plate. */
  part: number;
  /** Region bit of the triangle's final vertex, as read by the wound material. */
  mask: number;
}

/** A single application of damage to an enemy. */
export interface DamageInfo {
  nukeBand?: import('../progression/callins/nukeBands').Fate;
  nukeSpeed?: number;
  nukeStand?: boolean;
  /** How this hit was made when the weapon name alone cannot say. */
  trick?: import('../progression/skillshots').KillTrick;
  amount: number;
  type: DamageType;
  /** World-space hit position. */
  point: THREE.Vector3;
  /** Normalized travel direction of the attack at the hit point. */
  dir: THREE.Vector3;
  /** Push in newton-seconds on ragdolls and severed parts. 0 uses a default for the type. */
  force: number;
  /** Extra rotational twist & high-velocity ragdoll fling multiplier (Hyper Mag Rebarrel). */
  ragdollTorque?: number;
  /** Which weapon or call-in caused it, e.g. 'smg', 'rocket', 'airstrike'. */
  source: string;
  /** Set by hit detection when a specific region was struck. */
  region?: GoreRegion;
  /** Bone index that was struck. */
  bone?: number;
  surface?: SurfaceImpact;
  /** Hitscan only. Can the remaining round pass this victim if it strikes flesh? */
  throughBody?: boolean;
  /** Distance from the first contact to the next world face or the end of the ray, in metres. */
  trackLimit?: number;
  /** Sword only: the plane of the cut, used for slice kills. */
  slicePlaneNormal?: THREE.Vector3;
  /** Forces a full gib on a lethal hit (a rocket's own contact, a crusher, and the like). */
  gib?: boolean;
  /** Multiplier on limb sever damage. Shotguns and swords are > 1. */
  severMult?: number;
  /** A blast's splash: how far out the body stood, as a share of the radius. Rings in src/enemies/blast.ts read it. */
  reach?: number;
  blastKind?: ExplosionKind;
  /** An enemy's own grenade (ExplosionSpec.throwTag): which throw it was, so squad chatter knows whose frag killed a man. */
  throwTag?: number;
  /** Goes through armour plates as if they were not there. A shaped charge's direct hit, or an armour-piercing round on a plated body. */
  pierces?: boolean;
  /** An armour-piercing round, armour or none: a carried shield does not stop it either. */
  armorPiercing?: boolean;
  /** Mod/fire-mode/direct-hit tag for riot shield resolution (src/enemies/shieldRules.ts). */
  shieldMode?: import('../enemies/shieldRules').ShieldMode;
  /** A kill floats up and burns away to ash (GoreSystem.vaporize): the Lance's beam and giant ball. */
  vaporize?: boolean;
  /**
   * A kill that drops him at once as a ragdoll seizing this way (gore/seize.ts), instead of whatever the damage model would
   * pick (dying on his feet, a rolled seize, none): an execution's own death (the katana disarm's cut throat). Single player.
   */
  deathSeize?: SeizeOptions;
  /**
   * Scripted burst on a lethal head hit. Shots force the burst outcome. Blunt finishers supply
   * the effect themselves. Both leave the body limp without a head-injury seizure.
   */
  headBurst?: boolean;
  /** The round's ammo mod (src/weapons/mods.ts): AP gets through plates, HP does not even try. See AMMO in src/weapons/data.ts. */
  load?: AmmoLoad;
  /** How a plate takes the round, from the gun's modded row (the Awl's extended barrel). Unset: by its source (enemies/damage.ts classOf). */
  armour?: 'light' | 'medium' | 'heavy';
  /**
   * How a hit broke the trunk (src/gore/torso.ts), picked by the host for co-op: cracked into pieces, torn at the waist,
   * or blown out with the body left whole.
   */
  torso?: 'crack' | 'waist' | 'blowout';
  /** TIAMAT's tear: share of the usual sideways speed the two halves leave each other at. A film slows them so they can be seen. */
  ripPull?: number;
  /** Set by gore on the hit that opened the belly and left the guts hanging out, so a co-op guest's replay hangs them too. */
  spill?: boolean;
  /**
   * Co-op: where the round was fired from when that is not the local player (a teammate's eye). What gore sizes by range
   * (a point-blank blowout, a gut shot, a pellet's wound) reads this in place of the local eye. Set by the damage model.
   */
  from?: THREE.Vector3;
  /** Co-op: a guest's own number for this hit, 1..65535, wrapping. The host's answer carries it back (net/world/hits.ts). */
  claim?: number;
  /** True when the round penetrated wall or cover geometry before striking the target. */
  throughWall?: boolean;
  /**
   * A katana execution's slice (gore/sliced.ts, single player only, never sent): up to 3 `more` planes, each cutting every
   * piece the ones before made; `hold` seconds the pieces hang together (0.14 to 0.6, default 0.14); `part` m/s apart across
   * the cut (default 0.55) and `slide` m/s along it (default 1.9). Left out, a slice is exactly the plain one.
   * `hinge` (gore/peel.ts, the banana peel): the cut stops at its low end (`at`, a world point; default his trunk's line at
   * the kill point's height, kept in his belly) and he comes apart as three pieces: his hips and legs, and two tops that
   * stay joined to them there and fold out from the cut, up to `angle` radians (default 2.0, at most 2.6), turned out at
   * `spin` rad/s as they let go (default 2.4, at most 5). `more` is not used with it. `reveal`: the cut torn open (the
   * skin's lip turned out along both edges, his ribs cut through on the cut faces, organs and guts out of the opening, a
   * fountain); with `vaporize`, sparks and a burnt glow and nothing that bleeds.
   */
  sliceOpts?: {
    more?: readonly { point: THREE.Vector3; normal: THREE.Vector3 }[]; hold?: number; part?: number; slide?: number;
    hinge?: true | { at?: THREE.Vector3; angle?: number; spin?: number };
    reveal?: boolean;
    /**
     * Cut down the middle but held whole where he stood (gore/cleave.ts): the two halves hang until the scene that cut him
     * opens them by hand and lets them go (`GoreSystem.cleaveHold`, `partCleave`). A one-plane cut; nothing else with it.
     */
    cleave?: boolean;
    /**
     * A many-plane cut (`more`) held as the katana multi-slash holds its pieces (gore/sliced.ts `HeldSlice`): a seam on every
     * line, the lines spraying one after another `step` s apart (highest first, the slice spray and its hiss), starting
     * `lead` s before the pieces part at `hold`, then the multi-slash's parting with his real insides. `lines`: drawn and
     * spraying but not cut. The precut is asked with `spray` too, so it is worked out with his insides.
     */
    spray?: { lead?: number; step?: number; lines?: readonly { point: THREE.Vector3; normal: THREE.Vector3 }[] };
    /** A scene has torn him already and draws the pieces (enemies/hound/split.ts): no cut, the body is only given back. */
    torn?: boolean;
    /** Immediate chop apart on contact: skips the katana's delayed hold/slide and launches both halves dynamically on frame 0. */
    instant?: boolean;
  };
  /**
   * Knee Flurry katana slice: held externally until the flying-knee slow-mo beat ends, with raised cut cap
   * and carried flight velocity + outward cut push on release (single player only).
   */
  flurrySlice?: FlurrySliceOptions;
  /**
   * Explicit stab wound (gore/stabHole.ts). The profile sets the size of the opening. `through` adds a tunnel
   * and exit, `edge` is the long axis in world space, and `snap` moves the entry onto nearby skin at a joint.
   */
  stab?: {
    blade: 'katana' | 'knife' | 'claymore';
    through?: boolean;
    edge?: THREE.Vector3;
    snap?: boolean;
  };
}

/** Tuning payload for a Knee Flurry held slice (`weapons/melee/kneeFlurry.ts`). */
export interface FlurrySliceOptions {
  /** Raised stacked cut cap for this held body (default 10). */
  maxCuts: number;
  /** Flight velocity carried from the flying knee, applied to every separated piece on release. */
  carryVelocity: THREE.Vector3;
  /** Min/max outward push speed (m/s) along cut planes added on top of `carryVelocity` at release. */
  pushRange?: readonly [number, number];
  /** Min/max random tumble angular speed (rad/s) applied to each separated piece on release. */
  tumbleRange?: readonly [number, number];
  /** Min/max extra upward pop speed (m/s) applied to each separated piece on release. */
  popRange?: readonly [number, number];
  /** World-time duration (s) each released piece trails blood through the air. */
  trailSeconds?: number;
}

/** A gun's ammo mod: armour-piercing, hollow-point or +P (ball rules, more damage). Unset is standard ball. */
/**
 * `rubber` is the Mattock's rubber bullet (weapons/mattock.ts RUBBER): blunt, no blood, no cut, a daze. `flash` its flash
 * shell: no damage, a burst where it lands that dazes every man near it.
 */
export type AmmoLoad = 'ap' | 'hp' | 'plusP' | 'flechette' | 'api' | 'dragon' | 'rubber' | 'flash' | 'needle' | 'pyro';
/**
 * A dart: the shotguns' flechettes and the Tacker's shredder needles (`needle`). Each one that reaches flesh opens its own small
 * dripping wound and adds to the body's bleed pool (enemies/damage.ts `dartBleed`), a smaller blood puff, and a needle in the wall.
 */
export const isDart = (load: AmmoLoad | null | undefined): boolean => load === 'flechette' || load === 'needle';

export interface RayHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
  surface: SurfaceKind;
  collider: RAPIER.Collider | null;
}

/** Collision membership bits. Combine with `|`. */
export const CG = {
  World: 1 << 0,
  Player: 1 << 1,
  Enemy: 1 << 2,
  Ragdoll: 1 << 3,
  Gib: 1 << 4,
  Debris: 1 << 5,
  Projectile: 1 << 6,
  /**
   * Nothing is made of it. What hangs loose across a way through, a window's blind, answers only to queries that carry it: rounds and
   * sight. The player's own movement (player/collide.ts) and cover queries leave it out, and he brushes it aside (world/furniture.ts).
   */
  Hung: 1 << 7,
  /** Stops the player and nothing else. Bullets, bodies, nav and light pass through: see Site.barrier in world/map/outpost. */
  Barrier: 1 << 8,
  /**
   * Nothing is made of it. A query that carries it is fire from aircraft outside the map, and passes the invisible
   * containment round it (Kit.containment), which stops every body and every other query as before.
   */
  Air: 1 << 9,
  /**
   * Nothing is made of it either. Signs, lamps and what stands on a desk stop rounds and sight lines only (world/furniture.ts): bodies
   * pass them, and so does a query that carries this, for cover that shelters a man.
   *
   * Not 1 << 10 to 1 << 13: gore has those for itself (rag.ts `LIVING_LEG` and `LIVING_UPPER`, restProps.ts). While this was 1 << 10 a
   * man's own legs and his friends' counted as a wall to every question about cover asked near the player.
   */
  Sturdy: 1 << 14,
} as const;

/** Lifecycle shared by all systems. `update` is called by Game once per frame. */
export interface GameSystem {
  init?(ctx: Ctx): void | Promise<void>;
  /** Called once per frame. Pick the clock you need from ctx.time. */
  update?(): void;
  /** Called when a new run starts. Clear all transient state. */
  reset?(): void;
}

// ---------------------------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------------------------

export type GradeName = 'default' | 'bloodthirst' | 'hellfire' | 'berserk' | 'slowmo' | 'adrenaline' | 'overdrive' | 'death' | 'thermal' | 'blackout';

export interface PostFx {
  /** Signed lateral motion during a bullet camera draw. */
  bulletDrift?: number;
  /** Crossfades the colour grade. */
  setGrade(name: GradeName, blendSeconds?: number): void;
  /** Additive full-screen flash that decays over `seconds`. */
  flash(color: THREE.ColorRepresentation, intensity: number, seconds: number): void;
  /**
   * Timed brightness pulse: rises to `1 + peak` exposure over `rise` s, holds for `hold` s, fades over `fade` s.
   * Optional subtle additive `tint` (at `tintStrength` peak). Skipped when the reduce-flashes setting is on.
   */
  exposurePulse?(peak: number, rise: number, hold: number, fade: number, tint?: THREE.ColorRepresentation, tintStrength?: number): void;
  /** Short chromatic aberration pulse. */
  chromatic(amount: number, seconds: number): void;
  /** Short radial zoom blur pulse centred on the screen. */
  radialBlur(amount: number, seconds: number): void;
  /** 0..1 continuous speed effect (edge smear and speed lines). */
  setSpeed(amount: number): void;
  /** 0..1 continuous low-health effect (red vignette, desaturation, pulse). */
  setLowHealth(amount: number): void;
  /** 0..1 continuous softening of the whole image, the middle of it included: under fire, or still seeing stars. */
  setSuppression?(amount: number): void;
  /** Directional hit marker: a red bloom on the screen edge. `angle` is radians, 0 = ahead, clockwise. */
  damageDirection(angle: number, intensity: number): void;
}

export interface DynamicLights {
  /** A short-lived point light from a pool. The brightest few are live at once. */
  flash(position: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, radius: number, seconds: number): void;
  /** Puts out the flashes within `reach` of a point. */
  quench?(position: THREE.Vector3, reach: number): void;
  /** Persistent fixture lights (ceiling lamps, sconces, emergency beacons) that can be toggled or shot out. */
  addFixture?(spec: { position: THREE.Vector3; color: THREE.ColorRepresentation; intensity: number; radius: number; enabled?: boolean }): number;
  setFixtureEnabled?(id: number, enabled: boolean): void;
  /** Moving fixtures can supply their current world position with the intensity. */
  setFixtureIntensity?(id: number, intensity: number, position?: THREE.Vector3): void;
  removeFixture?(id: number): void;
  clearFixtures?(): void;
}

/**
 * A round chips stone (`bullet`), punctures plate (`bulletMetal`) or dents it (`bulletDent`), tears timber
 * (`bulletWood`), stars glass (`bulletGlass`) or digs a divot in soil (`bulletDirt`).
 * `exit` is the pale spall on the far side of concrete. Fire leaves `soot` under what burned.
 */
export type DecalKind =
  | 'bullet' | 'bulletMetal' | 'bulletDent' | 'bulletWood' | 'bulletGlass' | 'bulletDirt'
  | 'scorch' | 'soot' | 'grease' | 'blood' | 'bloodPool' | 'bloodSmear' | 'slash' | 'crack' | 'exit';

/** How big a blast's lasting mark is (`render/craters.ts`): a hand grenade's scorch up to a nuke's crater. */
export type CraterTier = 'grenade' | 'rocket' | 'shell' | 'bomb' | 'huge';
/** Which picture set a mark is drawn from: the floor it landed on, or `wall` for a soot splash on a wall or ceiling. */
export type CraterSet = 'concrete' | 'dirt' | 'metal' | 'wall';

export interface DecalSystem {
  /** A supplied random source keeps local mark variation off the game stream. */
  add(kind: DecalKind, position: THREE.Vector3, normal: THREE.Vector3, size: number, rotation?: number, random?: () => number): void;
  /** A metal mark in a movable plate or helmet's local coordinates. */
  addAttachedMetal?(object: THREE.Object3D, point: THREE.Vector3, normal: THREE.Vector3, size: number): void;
  /**
   * A blast's lasting mark, `size` metres across, lying on the surface whose normal is `normal`. A mark close to one
   * already on the same face refreshes that one instead of stacking. `glow` 0..1: a brief ember glow while it is fresh.
   * `scorchOnly` leaves a flat burn even on a surface that would normally have a dent.
   * Returns false when the mark was skipped (the pool is full of marks still fading out, and this one is small).
   */
  crater?(position: THREE.Vector3, normal: THREE.Vector3, tier: CraterTier, set: CraterSet, size: number, glow?: number, scorchOnly?: boolean): boolean;
  /** Stamps a persistent floor scorch/ash mark onto the scorch atlas (`ScorchMap`). */
  stampScorchFloor?(x: number, y: number, z: number, radius: number, strength?: number, ash?: boolean): void;
  clear(): void;
}

/** A static coloured light that gets baked into the light volume. */
export interface BakedLight {
  position: THREE.Vector3;
  color: THREE.ColorRepresentation;
  intensity: number;
  radius: number;
}

export interface VoxelGridDescriptor {
  data: Uint8Array;
  origin: readonly [number, number, number];
  dims: readonly [number, number, number];
}

export interface LightVolumeBakeInput {
  /** Minimum indirect diffuse light (linear RGB), including on characters in deep shade. */
  ambientFloor?: readonly [number, number, number];
  /** The same for world surfaces only. Defaults to `ambientFloor`. */
  surfaceFloor?: readonly [number, number, number];
  bounds: THREE.Box3;
  lights: BakedLight[];
  /** Solid-space test used for occlusion, in world coordinates. */
  isSolid(x: number, y: number, z: number): boolean;
  /** Optional direct 1 m occupancy grid matching `isSolid`, avoiding millions of closure calls on the main thread. */
  voxelGrid?: VoxelGridDescriptor;
  /** Target voxel edge in meters. Defaults to 1.5. Dimensions are capped at 200 x 48 x 200. */
  voxelSize?: number;
}

export type WorldMaterialName =
  | 'concrete' | 'concreteDark' | 'asphalt' | 'steel' | 'steelDark' | 'rust' | 'grate' | 'hazard' | 'panel' | 'tile'
  | 'dirt' | 'sand' | 'tarmac' | 'dryConcrete' | 'dryRoad' | 'dryPaving' | 'glass' | 'rubber' | 'paintRed' | 'paintYellow' | 'paintWhite'
  | 'emissiveCyan' | 'emissiveMagenta' | 'emissiveOrange' | 'emissiveRed' | 'emissiveWhite' | 'lava' | 'plaster' | 'carpet' | 'emissiveDim' | 'screen'
  // The Office's finishes, lights and brass.
  | 'terrazzo' | 'marble' | 'wallPaint' | 'ceilTile' | 'weave' | 'glazed' | 'cladding' | 'paver' | 'blacktop' | 'wetConcrete' | 'gridMetal' | 'wood' | 'brass' | 'carPaint' | 'panelLit' | 'lampWarm' | 'neonTeal';

export interface MaterialLibrary {
  /** Prepare the procedural textures used by the map and its debris while the CPU bakes occlusion. */
  prepareWorld?(names: Iterable<string>): Promise<void>;
  /** Shared PBR world material. World-space UVs at 1 unit = 1 meter, per the tiling in the texture set. */
  world(name: WorldMaterialName): THREE.Material;
  /** Injects the engine's lighting (light volume, fog) into a custom MeshStandardMaterial. Call before first use. */
  patch<T extends THREE.MeshStandardMaterial>(material: T): T;
}

export interface RenderSystem extends GameSystem {
  readonly contextLost?: boolean;
  prepareEnvironment?(preset: import('../render/Sky').Atmosphere): Promise<void>;
  renderer: THREE.WebGLRenderer;
  /** CSS viewport height cached on resize, independent of drawing-buffer resolution. */
  readonly cssHeight?: number;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** World position and weight of a close wet surface in the local beam. */
  readonly wetFocus?: THREE.Vector4;
  /** First-person weapon scene. Drawn after the world with a cleared depth buffer and its own FOV. */
  viewScene: THREE.Scene;
  viewCamera: THREE.PerspectiveCamera;
  materials: MaterialLibrary;
  post: PostFx;
  lights: DynamicLights;
  decals: DecalSystem;
  /** Scene controls for mission power cuts. Moving lights and the player's beam stay independent. */
  /** A map's own light and air (`MapDef.look`), after its atmosphere and before the light bake. */
  setLook?(look: import('../render/look').SceneLook | undefined): void;
  setBakedLightScale?(scale: number): void;
  setSceneExposure?(scale: number): void;
  /** Bakes static lights. Call once after the map is built. */
  bakeLightVolume(input: LightVolumeBakeInput): Promise<void>;
  /** Bakes the same world again with its lights (`LightVolumeBakeInput.lights`) as they are now. */
  relight?(): Promise<void>;
  /** Pre-compiles scene, viewmodel, shadow, and runtime shader permutations against the HDR render target. */
  compileScene?(includePermutations?: boolean): Promise<void>;
  /** Scene depth from this frame, for soft particles. Null until the first render or when unavailable. */
  readonly depthTexture: THREE.DepthTexture | null;
  /** Render one frame. Reads the camera as left by CameraRig. */
  render(): void;
  /**
   * A frame that is not drawn (a test page between its drawn frames, core/proofmode.ts): what game code reads of render()'s
   * work is still done, and nothing goes to the GPU. No real player's page calls it.
   */
  settle?(): void;
  /**
   * X-ray: draws these meshes as silhouettes through anything in front of them, for the next rendered frame only.
   * Call it every frame they should show, so a pooled character can never stay lit. `strength` 0..1 fades them;
   * `visibleFill` 0..1 adds 3D-shaded visible-surface fill (used by FLIR thermal vision in dark rooms).
   */
  highlight(meshes: readonly THREE.Object3D[], color: THREE.ColorRepresentation, strength?: number, visibleFill?: number): void;
  /** A ring that sweeps out from `origin` at `speed` m/s over every surface in view, and dies out at `reach` metres. */
  sweep(origin: THREE.Vector3, color: THREE.ColorRepresentation, speed: number, reach: number): void;
  /** Quality preset 0 (low) to 3 (ultra). */
  setQuality(level: number): void;
  setAdaptive?(enabled: boolean): void;
  readonly qualityLevel?: number;
  /** World texture size as a share of the full edge: 0.5 in safe graphics, else 1. */
  readonly textureScale?: number;
  /** Whether screen-space ambient occlusion is applied to the scene this frame. */
  readonly ambientOcclusion?: boolean;
  readonly softwareRendering?: boolean;
  readonly graphicsProfile?: import('../render/quality').GraphicsProfile;
  readonly dynamicResolution?: { readonly scale: number; readonly enabled: boolean; readonly starved: boolean };
  renderSize?(): { width: number; height: number; scale: number };
  /** Registers a repeated opaque prop mesh (weapon, helmet, armor plate) for automatic instanced batching. */
  registerBatchedProp?(mesh: THREE.Mesh): void;
  unregisterBatchedProp?(mesh: THREE.Mesh): void;
  /** Depth-test the blade against the character. Only the depth pass scales for extended melee reach. */
  setStabOccluder?(root: THREE.Object3D | null, depthScale?: number): void;
  /** Execution victims take priority over ordinary stab contacts. */
  setViewOccluder?(root: THREE.Object3D | null): void;
  /**
   * Compiles, off the frame, the shaders an execution's view-occluder pass will draw `root` with (once per root), so the
   * scene's first frame with the hands up does not stall on them. Executions call it when a man is focused and as a scene
   * starts. At boot a temporary group can warm just the materials without allocating execution targets.
   */
  warmViewOccluder?(root: THREE.Object3D, materialsOnly?: boolean): void;
  drawCalls(): number;
  triangles(): number;
}

// ---------------------------------------------------------------------------------------------
// Physics
// ---------------------------------------------------------------------------------------------

/** The part of a travelling blast wave's reach its front crossed in one step, in metres from the centre. */
export interface RadialBand {
  /** The wave's own number, the same for all its bands: a body one band threw moves on into the next, and is not thrown twice. */
  id: number;
  inner: number;
  outer: number;
  /** Multiplies the ceilings on how fast a blast may throw a body. 1 when absent. */
  top?: number;
}

/** `band` is given only for a step of a travelling wave: then only what lies inside it is to be thrown. */
export type RadialListener = (center: THREE.Vector3, radius: number, strength: number, band?: RadialBand) => void;

export interface PhysicsSystem extends GameSystem {
  /** False if the accumulator did not advance the world this frame. */
  readonly stepped?: boolean;
  readonly R: typeof RAPIER;
  readonly world: RAPIER.World;
  /** Steps the simulation by world time. Runs fixed sub-steps with `scale` applied to the timestep. */
  step(dt: number): void;
  /** Blocking world raycast. `mask` is a CG combination; default is CG.World. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, mask?: number,
    include?: (collider: RAPIER.Collider) => boolean): RayHit | null;
  /** Sweep a vertical capsule through the world. Returns the first hit, or null. */
  sweepCapsule(
    from: THREE.Vector3, radius: number, halfHeight: number, motion: THREE.Vector3, mask?: number, stopAtPenetration?: boolean,
  ): { fraction: number; point: THREE.Vector3; normal: THREE.Vector3; collider: RAPIER.Collider } | null;
  /** True when a vertical capsule at `center` overlaps anything in `mask`. */
  overlapCapsule(center: THREE.Vector3, radius: number, halfHeight: number, mask?: number): boolean;
  /** Static world geometry. */
  addStaticBox(center: THREE.Vector3, halfExtents: THREE.Vector3, rotation: THREE.Quaternion | null, surface: SurfaceKind): RAPIER.Collider;
  addStaticMesh(vertices: Float32Array, indices: Uint32Array, surface: SurfaceKind): RAPIER.Collider;
  /** Surface kind stored on a collider. */
  surfaceOf(collider: RAPIER.Collider): SurfaceKind;
  /** Marks a static collider "no climb": the player's wall climb will not start on it. Wall runs and mantles still do. */
  markNoClimb(collider: RAPIER.Collider): void;
  /** False for a collider marked "no climb". */
  climbable(collider: RAPIER.Collider | null): boolean;
  /** Marks a static collider the end of a wall run: a louvre or a mesh across it. The run does not turn the corner on to it. */
  markRunStop?(collider: RAPIER.Collider): void;
  runnable?(collider: RAPIER.Collider | null): boolean;
  /** Applies a radial impulse to every dynamic body in range (ragdolls, gibs, debris). */
  radialImpulse(center: THREE.Vector3, radius: number, strength: number): void;
  /**
   * A directed blast on loose things: every dynamic body in the cone (`cosHalf` about `dir`, out to `range`) that nobody else
   * throws (gibs, organs, debris, sliced halves) leaves at `speed` m/s away from `origin`, less with distance. Ragdolls are
   * gore's to throw (`GoreSystem.punt`). Optional so a stand-in need not have it.
   */
  coneImpulse?(origin: THREE.Vector3, dir: THREE.Vector3, range: number, cosHalf: number, speed: number): number;
  /**
   * One step of a blast wave that travels (weapons/pressure.ts): throws only the bodies between `band.inner` and
   * `band.outer` metres out, with the falloff of the whole `radius`. Absent on a stubbed physics.
   */
  radialBand?(center: THREE.Vector3, radius: number, strength: number, band: RadialBand): void;
  /** Run before every sub-step. When a frame is split, the second argument
   * is the fraction of the frame reached by the end of this step. */
  readonly preStep: Set<(dt: number, fraction?: number) => void>;
  /** Told about every radialImpulse before it is applied, so frozen corpses can wake up and take it. */
  readonly radialListeners: Set<RadialListener>;
  /**
   * Listeners that throw things themselves, told of each band of a travelling wave as its front reaches them. One that is
   * in both sets hears a wave band by band; one only in `radialListeners` hears it once, at its start, as any blast.
   */
  readonly bandListeners?: Set<RadialListener>;
  /** Allocation-free raycast for hot paths. Writes into `out`, whose vectors must already exist. */
  raycastInto(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, mask: number, out: RayHit, filterFlags?: number): boolean;
  /** One fixed body at the origin, used as the far side of world-anchored joints such as stakes. */
  readonly anchorBody: RAPIER.RigidBody;
  /** Wall time of the last step() in milliseconds. Diagnostic only. */
  readonly stepMs: number;
}

// ---------------------------------------------------------------------------------------------
// Characters and gore
// ---------------------------------------------------------------------------------------------

/** High-level locomotion state fed to a character's animation each frame. */
export interface LocomotionInput {
  /** Horizontal speed in m/s. */
  speed: number;
  /** Movement direction in character space, unit length when moving. */
  moveX: number;
  moveZ: number;
  /** Aim offset relative to the body, in radians. */
  aimYaw: number;
  aimPitch: number;
  /** Additive head turns and protective shoulder movement, independent of aim. */
  attention?: { yaw: number; pitch: number; tilt: number; brace: number; near?: number };
  /** An armed soldier: true with his gun on someone, false with nobody to aim at. Left out, a body carries its weapon as its stance says and no more. */
  aiming?: boolean;
  /** 0 = upright, 1 = fully crawling. Set automatically once legs are lost. */
  grounded: boolean;
}

export type AnimAction =
  | 'attackMelee' | 'attackHeavy' | 'shoot' | 'throw' | 'leap' | 'land' | 'roar' | 'stagger' | 'block' | 'deathStumble';

/** A recovering body's free hand. The target is a point on the supporting surface in world space. */
export interface BalancePlant {
  readonly grip: THREE.Quaternion;
  readonly side: 1 | -1;
  readonly point: THREE.Vector3;
  readonly blend: number;
  readonly load: number;
  readonly lift: number;
  /** Wall only. Wrist in world space, direction into the wall in the actor's frame. */
  readonly wall?: {
    readonly wrist: THREE.Vector3;
    readonly towardX: number;
    readonly towardZ: number;
    readonly push: number;
  };
}

export interface CharacterAnimation {
  canPlantHand?(side: 1 | -1): boolean;
  /** False with a shield on the left arm, or that hand busy with a reload or a throw. */
  readonly freeHand?: boolean;
  /** Only set during the physical stumble's animation sample. */
  balancePlant?: BalancePlant | null;
  setLocomotion(input: LocomotionInput): void;
  /** Plays an action layer on top of locomotion. Returns its duration in seconds. */
  play(action: AnimAction, speed?: number): number;
  /**
   * Additive spring impulse on one bone in response to a hit (world-space direction). `worldPoint` is where it landed: with
   * it a body turns the shoulder that was struck. Left out, a hit to the trunk goes to one side and then the other.
   */
  flinch(bone: number, worldDir: THREE.Vector3, magnitude: number, worldPoint?: THREE.Vector3): void;
  /** Advance by world dt. `lod` 0 is full rate; higher values skip work. `probing` skips plan refreshes for velocity measurement. */
  update(dt: number, lod: number, probing?: boolean): void;
  /** Apply any ticks deferred at lower detail before replacing the animation with a scripted pose. */
  catchUp?(): void;
  /** After physics has written the bones of a body, standing, falling or dead: puts a gun he left on the floor back there. */
  settleGun?(): void;
}

export interface TorsoTrauma {
  energy: number;
  at: number;
  opened: boolean;
  /**
   * Gore overhaul 2b (gore/openings.ts): the blow-out's opening, in the frame of the bone it opened (`hb`, -1 for none):
   * where it went in (`hx..hz`) and came out (`ex..ez`), so a later hit can tell it went into the opening.
   */
  hb?: number; hx?: number; hy?: number; hz?: number; ex?: number; ey?: number; ez?: number;
  /** How many heavy hits into that opening made it worse, and the frame being added up and its weight so far. */
  worse?: number; wf?: number; we?: number;
  /** What each place on the trunk has taken (gore/torsoImpact.ts). */
  spots?: import('../gore/torsoImpact').TorsoSpot[];
  /** How far past giving way the place that just opened went, 0..1. Unset: an opening asked for by name, at full size. */
  load?: number;
}

/** In head-bone space, measured from the same surface that fits the shared skull. */
export interface FaceFit {
  readonly scale: number;
  readonly eyeX: number;
  readonly eyeY: number;
  readonly eyeZ: number;
  readonly brow: number;
  readonly mouthY: number;
  readonly mouthZ: number;
  readonly front: number;
}

/** Part of a body with its own skeleton, posed by the scene that tore it off (enemies/hound/split.ts). */
export interface TornPiece {
  readonly root: THREE.Object3D;
  /** Index-aligned with rig.bones. */
  readonly bones: readonly THREE.Bone[];
  /** Skinned, in bind space: the skin on material group 0, `GoreSystem.tornFlesh` on group 1. */
  readonly geometry: THREE.BufferGeometry;
  readonly skin: THREE.Material;
  readonly skeleton: THREE.Skeleton;
  readonly rig: RigDef;
  /** 1 for each bone this piece has. */
  readonly mask: Uint8Array;
  /** The bone the wound sprays from, where on it, and which way it faces, in that bone's space. */
  readonly anchor: number;
  readonly wound: THREE.Vector3;
  readonly facing: THREE.Vector3;
}

/** One live character mesh: skinned model, skeleton, animation and gore state. Pooled per archetype. */
export interface CharacterInstance {
  /** Present only during a bullet camera draw. */
  impactReveal?: import('../characters/anatomy/impactReveal').ImpactReveal;
  readonly archetype: string;
  readonly rig: RigDef;
  /** Add this to the scene. Set its position and rotation.y for placement. */
  readonly root: THREE.Object3D;
  /** Index-aligned with rig.bones. */
  readonly bones: readonly THREE.Bone[];
  readonly mesh: THREE.SkinnedMesh;
  readonly anim: CharacterAnimation;
  /** Regions cut off so far. */
  readonly severed: ReadonlySet<GoreRegion>;
  /** Stripped long bones and the frame the strip happened. Cleared when the character is reused. */
  readonly strippedLimbs?: Map<number, number>;
  readonly torsoTrauma?: TorsoTrauma;
  /** Hides a bone and all its children and optionally shows the baked stump cap. Pure visual; GoreSystem does the rest. */
  hideLimb(boneIndex: number, showCap?: boolean): void;
  /** Paints blood and bruising at a world point on a bone. It sticks to the skin and takes nothing away. */
  addWound(boneIndex: number, worldPoint: THREE.Vector3, radius: number): void;
  /** Damages the body itself. Near wounds merge into one bigger wound. Survives into ragdolls, corpses and limbs. */
  wound(hit: WoundHit): void;
  /** Optional, local-only surface wear while sliding after a vehicle contact. */
  readonly roadContact?: import('../characters/anatomy/roadContact').RoadContact;
  /** Local pressure only. A first collision supplies a normalised load.
   * Later support samples give a speed change in m/s over `seconds`. */
  pressTissue?(bone: number, point: THREE.Vector3, inward: THREE.Vector3, drag: THREE.Vector3, load: number, seconds?: number): boolean;
  /**
   * A rifle round's temporary cavity (gore/cavitation.ts): the skin round `point` swells `height` metres over `radius`
   * along the round's path `dir` (world), the part struck balloons round that path out to `girth` (metres, the bump's
   * width if not given). `hold` can keep the head or body still or restrict the wave to the torso.
   * `replace` clears earlier pulses if this one can be placed. Cosmetic only. False if no pulse was placed.
   */
  cavitate?(bone: number, point: THREE.Vector3, dir: THREE.Vector3, surface: SurfaceImpact | undefined, height: number, radius: number, reach: number, girth?: number, hold?: CavityHold, slow?: number, merged?: boolean, replace?: boolean): boolean;
  /**
   * A head swelling to burst tears open where the round went in (gore/cavitation.ts `headRingRadius`): a hole in the skin
   * at `point` (world) whose ragged, bloody rim grows until the burst. `headRadius` is the head's hit radius. Cosmetic.
   */
  tearHead?(bone: number, point: THREE.Vector3, headRadius: number): boolean;
  /** Snaps the limb at this bone's joint. It stays broken in animation, and as a ragdoll. False if already broken. */
  fracture(boneIndex: number, style: 'hyper' | 'limp', skew?: number): boolean;
  /**
   * What share of a blast's shove a living body takes, asked as each one arrives: a bomb suit that is holding (enemies/damage.ts
   * `suitBrace`) takes next to none. Null for everybody else.
   */
  brace?: (() => number) | null;
  /** Undoes one: a splint. */
  mendFracture?(boneIndex: number): void;
  isFractured(boneIndex: number): boolean;
  /** What a world-space copy of this body should be drawn with. */
  readonly skinMaterial: THREE.Material;
  /** Geometry and material detail, 0 to 3. */
  setLod?(level: number): void;
  /** Enables or disables dynamic shadow casting (used to cull characters outside the dynamic shadow map). */
  setShadowActive?(active: boolean): void;
  /** Freezes or unfreezes bone matrixAutoUpdate when animation is paused at LOD 3. */
  setBonesFrozen?(frozen: boolean): void;
  /** Hits per bone that broke nothing yet. Gore's to read and write. Reset with the instance. */
  readonly stress: Float32Array;
  /** 0..1 overall blood coverage on the skin. */
  readonly bloodiness?: number;
  setBloodiness(amount: number): void;
  /** 1-based pooled dynamic UV blood layer, or 0 when clean / unassigned. */
  readonly bloodMapLayer?: number;
  /** True when the most recent `wound()` call promoted a merged hole into a crater. */
  readonly lastWoundPromoted?: boolean;
  /**
   * Wear you can see: `region` stands at `spent` of its health pool, 0 to 1, after a hit that wears as `kind`
   * (characters/anatomy/wear.ts `wearKindOf`): its skin is drawn torn that far through. `addWear` is for a region with no
   * pool of its own. Only what is seen. Optional so a stand-in need not wear.
   */
  setWear?(region: GoreRegion, spent: number, kind: 0 | 1 | 2 | 3): void;
  addWear?(region: GoreRegion, share: number, kind: 0 | 1 | 2 | 3, most?: number): void;
  /** How worn a region is drawn, 0 to 1. */
  wearOf?(region: GoreRegion): number;
  /** 0..1 char from fire (1 to 2 is the Lance's vaporize), and what it stands at. Optional so a stand-in need not burn. */
  setBurn?(amount: number): void;
  readonly burn?: number;
  /** How hot its char still is, 1 alight to 0 cold: the glow in the cracks. Gore's fire keeps it (gore/fire.ts). */
  setEmber?(heat: number): void;
  /** Where the fire caught, a world point on a bone: the char walks out from there, and the skin burns through there first. */
  setBurnOrigin?(boneIndex: number, worldPoint: THREE.Vector3): void;
  /** How far the fire has burnt through the skin, 0 to 1: charred muscle, then bone, where it has burnt longest. */
  setBurnThrough?(amount: number): void;
  readonly burnThrough?: number;
  /** How dry the blood and the bared flesh on it are drawn, 0 wet to 1 dry (gore dries the dead where they lie). */
  setDry?(amount: number): void;
  /**
   * The layer under the skin (gore overhaul 2, stage 1; `Character.stripLimb` and the rest, docs/notes/characters.md):
   * skin opened on to the inner body. A band stripped round a limb segment to the bone, a bore right through along a
   * shot, a patch torn off at a point. False, doing nothing, on what cannot be opened. Each screen opens its own bodies.
   */
  stripLimb?(boneIndex: number, worldPoint: THREE.Vector3, half: number, depth?: number, char?: number): boolean;
  /** `depth` over 1 steepens the wall. Optional `travel` ends the channel inside the model, measured from the entry. */
  boreThrough?(boneIndex: number, worldPoint: THREE.Vector3, worldDir: THREE.Vector3, radius: number, char?: number, depth?: number, ragged?: number, tag?: number, travel?: number): boolean;
  /** Closes the openings `boreThrough` was given `tag` for (the oldest of a body's stab holes, gore/stabHole.ts). */
  closeOpenings?(tag: number): boolean;
  /** Clears muscle strands across open bores past bone depth on this body only (anatomy/open.ts). */
  cleanBores?(on: boolean): void;
  openPatch?(boneIndex: number, worldPoint: THREE.Vector3, radius: number, depth?: number, char?: number): boolean;
  /** An organ has been thrown out of this body: it is no longer drawn inside it. `left` chooses the lung. */
  takeOrgan?(organ: 'lung' | 'heart' | 'liver' | 'stomach', left?: boolean): void;
  /** Bitmask of organs already thrown out of this body (`1 << Organ.<name>`). */
  readonly organsGone?: number;
  /** Last fitted interior. A delayed spill keeps the values from the cut. */
  readonly organInjuries?: readonly import('../characters/anatomy/organId').OrganInjury[];
  readonly faceFit?: FaceFit;
  /** Read-only bind-space damage used to fit the remaining material in a facial opening. */
  readonly woundCells?: readonly Readonly<import('../characters/anatomy/damageMemory').DamageCell>[];
  /** Set a persistent facial state on this body. Detached parts also stay hidden when baked for a cut. */
  markFacePart?(id: number): void;
  /** His own head pressed out of shape against flat faces (characters/headPress.ts), until he is given back. */
  pressHead?(presses: readonly import('../characters/headPress').HeadPress[]): boolean;
  /** Newly broken parts of a visor or breathing mask baked into the skin. */
  breakFaceGear?(bits: number): number;
  visorAt?(point: THREE.Vector3, radius: number): boolean;
  readonly visorCentre?: THREE.Vector3;
  readonly missingTeeth?: number;
  readonly chippedTeeth?: number;
  damageTeeth?(missing: number, chipped: number): void;
  /** Render-only hinge and socket motion while these parts remain seated. */
  setFacePose?(pose?: import('../characters/anatomy/teeth').FacePose): void;
  /** A fitted cranial opening. Its centre and half-vector are in head space. */
  openCranium?(centre: THREE.Vector3, half: THREE.Vector3, radius: number, section: boolean, slot: number, roll?: number): boolean;
  /** Emissive flash on hit. */
  hitFlash(intensity: number): void;
  /** Attaches a prop (gun, shield, stump) to a bone. Falls with the bone when severed. */
  attachProp(boneIndex: number, prop: THREE.Object3D, untilReset?: boolean): void;
  /** Collapses a bone's skin away without registering a stand-in prop on it (e.g. neck under a partial head stump). Undone at reset. */
  fold?(boneIndex: number): boolean;
  /** Folds a bone's skin away and mounts `prop` in its place until reset; the bone stays. Set `replace` to swap an existing stand-in. */
  standIn?(boneIndex: number, prop: THREE.Object3D, replace?: boolean): boolean;
  /** True when `boneIndex` currently has a stand-in prop (e.g. a partial head stump) mounted in place of its skin. */
  hasStandIn?(boneIndex: number): boolean;
  /**
   * A second skinned mesh showing only the chain from `boneIndex` down, with the child-side stump cap
   * visible, posed exactly like this instance right now. GoreSystem drives its bones from rigid bodies.
   */
  spawnSevered(boneIndex: number): SeveredLimb;
  /** CPU-skinned copy of the current pose in world space, for plane slicing. Caller owns the geometry. */
  bakePose(bind?: boolean, keepSkinning?: boolean): THREE.BufferGeometry;
  /** CPU-skinned copy of internal anatomy (skeleton, organs, bowel, teeth) in world space for slice clipping. */
  bakeInteriorPose?(opts?: {
    far?: boolean;
    skipOrgans?: number;
    skipBrain?: boolean;
    planePoint?: THREE.Vector3;
    planeNormal?: THREE.Vector3;
    /** Several cut planes (a many-plane katana execution cut): a bone is culled only when every plane culls it. */
    planes?: readonly { readonly point: THREE.Vector3; readonly normal: THREE.Vector3 }[];
    keepSkinning?: boolean;
  }): THREE.BufferGeometry | null;
  /** Returns the instance to its pool, restored to pristine state. */
  release(): void;
}

export interface SeveredLimb {
  readonly root: THREE.Object3D;
  readonly mesh: THREE.SkinnedMesh;
  /** Same indexing as the source rig. Only the severed chain is meaningful. */
  readonly bones: readonly THREE.Bone[];
  /** Mount a replacement cut surface for the lifetime of this loose part. */
  mountEnd?(bone: number, prop: THREE.Object3D, tuck?: THREE.Vector3): void;
  /** A loose limb keeps taking wounds. */
  wound(hit: WoundHit): void;
  pressTissue?: CharacterInstance['pressTissue'];
  /** As the body's (`CharacterInstance.stripLimb`, `boreThrough`): a loose limb opens too. */
  stripLimb?(boneIndex: number, worldPoint: THREE.Vector3, half: number, depth?: number, char?: number): boolean;
  boreThrough?(boneIndex: number, worldPoint: THREE.Vector3, worldDir: THREE.Vector3, radius: number, char?: number, depth?: number, ragged?: number, tag?: number): boolean;
  isFractured(boneIndex: number): boolean;
  /** As the body's: a limb cut from a burning body burns on. */
  setBurn?(amount: number): void;
  readonly burn?: number;
  setEmber?(heat: number): void;
  setBurnThrough?(amount: number): void;
  readonly burnThrough?: number;
  /** As the body's: the blood on a limb dries where it lies. */
  setDry?(amount: number): void;
  release(): void;
}

/** The portion of a character or limb needed to follow a contact after recoil. */
export interface WoundAttachment {
  readonly bones: readonly THREE.Object3D[];
  readonly mesh?: THREE.SkinnedMesh;
  readonly epoch?: number;
}

/** One wound, in world space. `WoundKind` in `characters/anatomy/wounds.ts` lists the kinds. */
export interface WoundHit {
  kind: number;
  /** Metres along the shot from the first entry on this body, for impact replay. */
  trackDepth?: number;
  /** Length of the finite internal projectile path from this entry, in world metres. */
  boreDepth?: number;
  /** Internal channel radius before the exit flare. */
  boreRadius?: number;
  /** Surface response only. Travel can differ from the inward axis of a scrape. */
  family?: import('../gore/damageFamily').DamageFamily;
  travel?: THREE.Vector3;
  surface?: SurfaceImpact;
  bone: number;
  point: THREE.Vector3;
  /** Into the body. A wound is a slot along this line. */
  dir: THREE.Vector3;
  radius: number;
  /** How far under the skin it goes. */
  depth: number;
  /** 0 a clean edge, 1 torn. */
  ragged: number;
  /** Through-wound entry relative to the exit, in bind space for precise hits, world space otherwise. */
  channel?: THREE.Vector3;
  /** A gash: which way it runs, and half its length. */
  along?: THREE.Vector3;
  length?: number;
  /** Let the release travel from one end of an ordinary close sweep to the other. */
  traverse?: boolean;
  /** Metres past touching at which this merges with a wound already there. */
  reach?: number;
  /** Optional ceiling (metres) on how wide this wound may grow through merging. */
  maxRadius?: number;
}

export interface CharacterLibrary extends GameSystem {
  /** Starts fetching and decoding character models & atlases early without waiting. */
  prefetch?(archetypes?: string[]): void;
  /** Display models need their skin and rig, without the combat warm-up. */
  load(archetypes?: string[], purpose?: 'play' | 'display'): Promise<void>;
  /** Keep an active remote player out of the pool's automatic corpse recycling. */
  spawn(archetype: string, role?: 'player'): CharacterInstance;
  rig(archetype: string): RigDef;
  archetypes(): string[];
  /** Every model loaded by now, on-request ones too. */
  loaded?(): string[];
  /** This model is loaded and can be spawned now: any of the cast, or an on-request model (`archetypes.ts`) once named to `load`. */
  has?(archetype: string): boolean;
}

export interface CapsuleHit {
  surface?: SurfaceImpact;
  /** Distance along the ray. */
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  bone: number;
  region: GoreRegion;
}

export interface SeverResult {
  /** Regions removed, including the requested one. */
  regions: GoreRegion[];
  /** World position of the stump, for AI and effects. */
  stump: THREE.Vector3;
  /** Set by a cut through the spine: the top half, dragging itself along the floor. */
  torso?: TorsoHalf;
  /** The loose piece this cut made, as a corpse hit (for `GoreSystem.holdPart`): an execution's torn-off arm. */
  limb?: CorpseHit;
}

/** The top half of a character cut at the waist. Gore drives it. It claws at the player unless told otherwise. */
export interface TorsoHalf {
  readonly position: THREE.Vector3;
  /** False once it has bled out or been shot dead. */
  readonly alive: boolean;
  setTarget(point: THREE.Vector3): void;
  /** Stops it. It goes limp and settles like any corpse. */
  kill(): void;
}

export interface RagdollOptions {
  /** World-space impulses to apply on spawn. */
  impulses?: { bone: number; point: THREE.Vector3; impulse: THREE.Vector3; torque?: number }[];
  /** Linear velocity the character already had. */
  velocity?: THREE.Vector3;
  /**
   * Whole-body speed (m/s) a blow throws it at, on top of everything else: given to a fresh ragdoll and to a body that was
   * already on physics (a living ragdoll on its muscles). The flying side kick and flying knee throw what they kill with it.
   */
  throw?: THREE.Vector3;
  /** Fastest `throw` may put the whole body (m/s). Left out, `RagTuning.maxBlastSpeed` (10). */
  maxThrow?: number;
}

/** Active sliding ragdoll summary for continuous scrape loop audio. Reused across frames. */
export interface RagdollSlide {
  /** Stable per-chain id for tracking the same ragdoll across frames. */
  id: number;
  position: THREE.Vector3;
  /** Smoothed tangential slide speed in m/s (full-gravity equivalent). */
  speed: number;
  material: 'flesh' | 'armored' | 'machine';
  /** Fresh bleeding/wet flesh (can switch concrete skid to wet scrape). */
  wet: boolean;
}

/** `GoreSystem.prepareHeadSplit`. */
export interface HeadSplitOptions {
  /** The energy blade's cut: the faces burnt dark with a hot edge, nothing wet. */
  seared?: boolean;
}

/** A head split in two on his neck (gore/ysplit.ts). `side`: 1 his left half, -1 his right. */
export interface HeadSplit {
  readonly group: THREE.Group;
  readonly mounted: boolean;
  /** His throat gaping round the blade before the cut, 0 a slit to 1 wide open. Gone once the halves are on. */
  throat(k: number): void;
  /** Puts the halves on him where his head was. False if the head is gone. */
  mount(): boolean;
  /** 0 closed, 1 fully peeled (a little past 1 is allowed, for the bounce). */
  open(left: number, right?: number): void;
  /** The top of a half as it stands now, world. */
  tip(side: 1 | -1, out: THREE.Vector3): THREE.Vector3;
  /** The hinge at his throat, world. */
  base(out: THREE.Vector3): THREE.Vector3;
  /** The way a half's cut face looks, world. */
  faceNormal(side: 1 | -1, out: THREE.Vector3): THREE.Vector3;
  /** The energy blade's seared edge, 0..1. */
  glow(k: number): void;
}

/** What one blow does to a man's own head (`GoreSystem.maulHead`). Each is as well as whatever came before. */
export interface HeadBlow {
  /** The way it came from, out of the head (world). */
  from: THREE.Vector3;
  source: string;
  teeth?: boolean;
  /** The jaw broken off one hinge and hanging by the other. */
  jaw?: boolean;
  /** Out of their sockets, on their strings. `out`: torn free. */
  eyes?: 'one' | 'both' | 'out';
  /** The skull broken open there, a plate of it off and the brain out. */
  crack?: boolean;
  /** Every face his head has been pressed against by now, head axes. */
  press?: readonly import('../characters/headPress').HeadPress[];
}

/** One bone of a ragdoll in somebody's hands (`GoreSystem.grapple`). World space. */
export interface GrappleGoal {
  bone: number;
  /** Where the bone's joint should be, and the turn it should have. */
  at?: THREE.Vector3;
  turn?: THREE.Quaternion;
  /** Per second: how quickly it closes on them; and the fastest it may go, m/s. */
  rate: number;
  max: number;
  /** 0..1: how firmly it is held. 0 lets it be. */
  hold: number;
  /** A knock, m/s, added once this frame. */
  add?: THREE.Vector3 | null;
  /** 0..1 of the way there this frame, put there and not driven: a limb wound round something no pull gets it off, a trunk rolled over its own arm. Needs `at` and `turn`; it keeps up to `max` of its speed. */
  put?: number;
}

export interface GoreSystem extends GameSystem {
  owns?(char: CharacterInstance): boolean;
  /** The map was put back: blood and loose pieces go, and each body and limb `place` has another spot for (the point under it) is laid there. */
  resettle?(place: (at: THREE.Vector3) => THREE.Vector3 | null): void;
  nuclear?: Pick<import('../gore/nukeBodies').NukeBodies, 'light'>;
  nuclearDeath?(char: CharacterInstance, uid: number, damage: DamageInfo, machine: boolean): boolean;
  nuclearGround?(zero: THREE.Vector3, scale: number): void;
  /** Ray test against the drawn surface for gunfire, or the rig's hit capsules for other callers. */
  raycastCharacter(char: CharacterInstance, origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, precise?: boolean): CapsuleHit | null;
  /** Marks a stripped segment and opens the wound. True only on the first strip. */
  stripLimb?(char: CharacterInstance, damage: DamageInfo): boolean;
  /**
   * Cuts off a limb. Spawns the physics part, blood trail and stump spray. Works alive or dead.
   * `velocity` is how fast the character was moving, which the limb keeps.
   */
  sever(char: CharacterInstance, region: GoreRegion, damage: DamageInfo, velocity?: THREE.Vector3): SeverResult | null;
  /**
   * A head cut half off: severed, but still on by the side of the neck toward `intact` (world), hanging there on its own
   * physics (gore/hang.ts). Single player only.
   */
  severHanging?(char: CharacterInstance, damage: DamageInfo, intact: THREE.Vector3): SeverResult | null;
  /** Metres between the two sides of a hanging head's neck where it still holds; NaN when none hangs off him. */
  hangGap?(char: CharacterInstance): number;
  /**
   * His head built to be split down the middle in a Y from the throat up (gore/ysplit.ts), as he is now; `mount` on the
   * result puts it on him where his head was, `open` peels the halves. Null for a machine or a head already gone. Single
   * player only.
   */
  prepareHeadSplit?(char: CharacterInstance, opts?: HeadSplitOptions): HeadSplit | null;
  /** Hands the character to physics. The instance stays owned by GoreSystem until it despawns. */
  ragdoll(char: CharacterInstance, options?: RagdollOptions): void;
  /**
   * Blows the character into limbs, the trunk's broken pieces, organs and mist. Releases the instance. `damage`, the killing
   * hit, chooses how the trunk breaks (and is told: `damage.torso`).
   */
  gib(char: CharacterInstance, center: THREE.Vector3, force: number, damage?: DamageInfo): void;
  /**
   * A big round through the trunk of a body about to die: its far side opened to the ribs and spine, pieces and blood out of
   * it, and guts hanging from an opened belly. The body stays; the caller kills it as it would have. Optional for stand-ins.
   */
  blowOut?(char: CharacterInstance, damage: DamageInfo): void;
  /** Prepares shared geometry before play. A fixed mission cast yields between models for loading screen paints. */
  warm?(paint?: () => Promise<void>): void | Promise<void>;
  /** A character's foot came down at this point, `strength` as the animator gives it: wet feet leave prints (`gore/tracks.ts`). */
  footfall?(char: CharacterInstance, x: number, y: number, z: number, strength: number): void;
  /** The wet cut face every opened body shows inside, for a scene that opens one itself. */
  readonly tornFlesh?: THREE.Material;
  /** Takes over a piece a scene tore off by hand, as a ragdoll. `motion`: six numbers a bone, as `handOver` takes them. */
  dropTorn?(piece: TornPiece, motion: Float32Array): void;
  /** Bisects the character along a world plane into two physics halves. Releases the instance. */
  slice(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, damage: DamageInfo): void;
  /**
   * Katana executions (gore/katana.ts, single player only). `precut`: works the slice on these planes out over the next
   * frames, one plane a frame, from his pose now, so the kill's slice only places the pieces (a pose moved 2 cm or more
   * since, or other planes, cut afresh). The first plane is the kill's own (`point`, `slicePlaneNormal`), the rest its
   * `sliceOpts.more`.
   */
  precut?(char: CharacterInstance, planes: readonly { point: THREE.Vector3; normal: THREE.Vector3 }[], opts?: DamageInfo['sliceOpts'], vaporize?: boolean): void;
  /** A thin cut line where the plane meets his skin on the side facing the camera, with three slow drips; `glow` an orange seam, no blood. He is not hurt. */
  cutLine?(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, glow?: boolean, plates?: readonly THREE.Mesh[]): void;
  /** One long opening in his belly from `from` to `to`, guts out of it and pieces thrown the way `damage.dir` goes. The body stays whole. */
  tearOpen?(char: CharacterInstance, from: THREE.Vector3, to: THREE.Vector3, damage: DamageInfo): void;
  /**
   * A cut throat: a wide flat fan of blood out of the front of his neck along `dir` in `beats` (3) beats over 0.6 s reaching
   * `reach` (1.2) m, an arterial rope for 2.5 s, a sheet on a wall, drops on the floor. `vaporize`: sparks and embers, no blood.
   * `pulse`: no fan. A heartbeat instead (gore/katana.ts `KatanaGoreTuning.pulse`): one or two jets and the rope pumped on
   * each beat, each weaker, following his neck, and the blood pouring down his front (the katana disarm's man on his knees).
   */
  throatSpray?(char: CharacterInstance, dir: THREE.Vector3, opts?: { beats?: number; reach?: number; vaporize?: boolean; pulse?: boolean }): void;
  /** The blood shake: a line of drops `length` m along `dir` on the floor under `from`, six drops in the air; `scorch` a mark that fades in 2 s, with sparks. */
  flickLine?(from: THREE.Vector3, dir: THREE.Vector3, length: number, kind?: 'blood' | 'scorch'): void;
  /**
   * The signature head kill. Takes ownership of the character, like ragdoll, and the body goes limp on this frame.
   * `outcome` (`HeadOutcome`) is what happens to the head; left out it is a blast's: a burst at 40 or more, else off whole.
   * On a body gore already has (down, rising or dead) it bursts the head or leaves it.
   */
  headshot(char: CharacterInstance, damage: DamageInfo, velocity?: THREE.Vector3, outcome?: HeadOutcome): void;
  /**
   * Whether this body's head is swelling to burst (a cavitating round, gore/cavitation.ts `headBeat`): still on for a few
   * hundredths of a second of world time, but gone as far as the kill and any later round are concerned.
   */
  headGoing?(char: CharacterInstance): boolean;
  /** Pellets of one blast (this frame) that have met this head so far, counting this one. 0 for anything not a pellet. */
  headPellets(char: CharacterInstance, damage: DamageInfo): number;
  /** Shed cosmetic headgear after a lethal hit clears armour. */
  shedShotGear?(char: CharacterInstance, dir: THREE.Vector3): void;
  /** The big pack on his back (an Elite's drum, rockets or tanks) torn off and thrown. False when he has none. */
  knockPack?(char: CharacterInstance, dir: THREE.Vector3): boolean;
  strikeVisor?(char: CharacterInstance, damage: DamageInfo): void;
  /** Nearest ragdoll, corpse or severed limb along a ray. Bodies stay shootable after death. */
  raycastCorpses(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, precise?: boolean, pellet?: boolean): CorpseHit | null;
  /** Pushes, wounds and possibly cuts up a dead body. */
  damageCorpse(hit: CorpseHit, damage: DamageInfo): void;
  /**
   * Leaves the mark of a hit on the body: holes, craters, gashes, burns, broken limbs. `severity` is the share of the
   * body's health this hit took. Call it for lethal hits too, before the body is handed over. True if a limb broke.
   */
  wound(char: CharacterInstance, damage: DamageInfo, severity: number, opts?: { skipSurfaceBleed?: boolean; holdOpen?: boolean }): boolean;
  /**
   * Co-op guest: the host says a hit of this player's (`claim`) went into the flesh. A bore or a worse wound held back
   * from it (`wound`'s `holdOpen`: the body wears plates, and a plate may have stopped it) is drawn now.
   */
  openTold?(claim: number): void;
  /** Suppresses generic ragdoll wall-slam splatter briefly after a dedicated kick wall-splat already painted the wall. */
  markWallSplat?(char: CharacterInstance): void;
  /** A living body gore has on the floor gets up now, whatever it had left to lie (co-op: the host's copy already has). */
  rouse?(char: CharacterInstance): void;
  /** A downed body has begun to get itself up and is not yet handed back (gore/index.ts). */
  rising?(char: CharacterInstance): boolean;
  /** Pins a corpse or limb to the world at a point, for the Stakegun. */
  pin(hit: CorpseHit, anchor: THREE.Vector3): void;
  /**
   * One frame of carrying a body by one bone (the Bellows, weapons/bellows.ts): a corpse or loose limb by the bone a corpse
   * hit named, a character gore has (dead, or down and alive) by its chest. `pull` gets that bone's position and velocity and
   * changes the velocity; the rest of the chain takes `share` of the change, and `float` of gravity is taken off it for the
   * frame. Returns the bone's position, or null once there is nothing to carry. Optional so a stand-in need not have it.
   */
  carry?(
    target: CorpseHit | CharacterInstance, pull: (position: THREE.Vector3, velocity: THREE.Vector3) => void, share?: number, float?: number,
  ): THREE.Vector3 | null;
  /**
   * A body that is down, alive and held off the floor does not gather itself to get up, and lies `lie` seconds once it
   * lands. Called every frame it is held, and once with a short `lie` as it is let go.
   */
  aloft?(char: CharacterInstance, lie: number): void;
  /** Return a downward throw upward once, when physics actually arrests its fall. */
  rebound?(char: CharacterInstance, speed: number): void;
  /** Where a body gore has is (its hips), written to `out`: a character, dead or down, or a corpse hit. False if there is none. */
  centerOf?(target: CharacterInstance | CorpseHit, out: THREE.Vector3): boolean;
  /** Mass-weighted linear velocity of a ragdoll body gore owns, written to `out`. False if none or inactive. */
  velocityOf?(target: CharacterInstance | CorpseHit, out: THREE.Vector3): boolean;
  /**
   * Throws a whole body as one, at the speed `impulse` (newton-seconds) gives its mass: a character gore has (dead, or down
   * and alive) or a corpse hit. `keep` is the share of its own motion it keeps. False if there was nothing to throw.
   */
  fling?(target: CharacterInstance | CorpseHit, impulse: THREE.Vector3, keep?: number, max?: number): boolean;
  /**
   * Holds a loose piece (a corpse hit, e.g. `SeverResult.limb`) by its bone at the world point `at` this frame: the bone is
   * driven there and the rest of the piece comes with it, gravity off. `at` null lets go, every part at `velocity` (m/s).
   * Call it every frame it is held. An execution's torn-off arm. False if there is nothing to hold.
   */
  holdPart?(hit: CorpseHit, at: THREE.Vector3 | null, velocity?: THREE.Vector3): boolean;
  /** A floor or a boot against his own head: gear, teeth, jaw, eyes, skull and shape, whichever the blow names. No stand-in. */
  maulHead?(char: CharacterInstance, blow: HeadBlow): boolean;
  /** What was in an opened skull, loose on the floor: `dir` the way it goes, `scale` his size. */
  spillBrain?(at: THREE.Vector3, dir: THREE.Vector3, scale: number): void;
  /** One frame of a whole ragdoll in somebody's hands, bone by bone (gore/index.ts `grapple`): the ground executions. */
  grapple?(char: CharacterInstance, goals: readonly GrappleGoal[], dt: number): boolean;
  /** Late render correction for a loose piece held rigidly between both hands. */
  poseHeldPart?(hit: CorpseHit, at: THREE.Vector3, rotation: THREE.Quaternion): void;
  /**
   * His feet kicked out from under him, on a body just knocked down (gore/index.ts `sweepFeet`): both shins and feet driven
   * along `dir` at `speed` m/s, the thighs at `thigh` of it, the chest and head `counter` m/s the other way and down. `out`
   * gets each part's impulse by bone. False when gore has no ragdoll of him. Optional so a stand-in need not have it.
   */
  sweepFeet?(char: CharacterInstance, dir: THREE.Vector3, speed: number, counter?: number, thigh?: number, out?: Map<number, THREE.Vector3>): boolean;
  /**
   * A scripted body handed to its ragdoll mid-move (gore/index.ts `handOver`; an execution's man thrown off a knee): every
   * part of the ragdoll just made of him starts at the speed and spin its bone had in the script, so the switch shows no
   * jump in how fast any part of him is going. `motion` is 6 numbers a bone, by bone index: world velocity (m/s), then world
   * angular velocity (rad/s). Call it right after the kill that made the ragdoll. False when gore has no ragdoll of him.
   */
  handOver?(char: CharacterInstance, motion: Float32Array): boolean;
  /**
   * Starts a seizure on a dead man's ragdoll on purpose (gore/seize.ts; gore/index.ts `seizeBody`), whatever the damage
   * model rolled or did not roll at his death: an execution's man convulsing once he is down. False when gore has no
   * ragdoll of him, or he is a machine.
   */
  seizeBody?(char: CharacterInstance, options: SeizeOptions): boolean;
  /**
   * A directed blast on the dead: every corpse and loose limb in the cone (`cosHalf` about `dir`, out to `range`, and anything
   * within `near` metres) is woken and thrown away from `origin` by `impulse` newton-seconds, falling to `edge` of it at the
   * far end. The living are thrown by the hit that reaches them. Returns how many it threw. `out`, when given, receives the
   * whole bodies it threw (at most 8). `spare`, when given, is asked of each whole body (its character and its handle) and a
   * body it answers true for is left alone.
   */
  punt?(
    origin: THREE.Vector3, dir: THREE.Vector3, range: number, cosHalf: number, impulse: number, near?: number, edge?: number,
    lift?: number, out?: CorpseHit[], spare?: (char: CharacterInstance, handle: unknown) => boolean,
  ): number;
  /**
   * Vaporized: the body goes limp, floats up off the floor turning slowly, glows and burns away to ash, then is gone. Takes
   * ownership like `ragdoll`. Past its cap the body is ash on the spot. Optional so a stand-in need not have it.
   */
  vaporize?(char: CharacterInstance, velocity?: THREE.Vector3): void;
  /**
   * Fire on a body (gore/fire.ts), the look of it only. `alight`: a living body is on fire this frame, called every frame
   * it burns: flames off the whole of it, a light, heat shimmer. `burnOn`: it died burning or by fire, called before the
   * body is handed over: the corpse burns on for seconds, blackening the rest of the way, then smoulders, and leaves soot
   * for blood; a limb or a piece thrown off by that death burns too. Optional so a stand-in need not have them.
   * `cooked` is the fire rules' share of the living body burnt through, which sets how hard its corpse curls. `seed` (the
   * enemy's uid) places a white phosphorus burn's specks, the same on every screen (gore/phosphorus.ts).
   */
  alight?(char: CharacterInstance, fireproof?: boolean, kind?: BurnKind, cooked?: number, seed?: number, rate?: number, through?: number): void;
  burnOn?(char: CharacterInstance, fireproof?: boolean): void;
  /**
   * Starts or upgrades a 3-tier Overgrowth-style bleeding wound on a flesh humanoid (humans and husks; never machines):
   * tier 1 flesh wound collar + slow drips, tier 2 mortal/heavy creeping soak + rivulets, tier 3 arterial spurt rope +
   * fast drenching stain. Optional so stand-ins need not implement it.
   */
  bleedWound?(
    char: CharacterInstance,
    bone: number,
    point: THREE.Vector3,
    tier: 1 | 2 | 3,
    /** `soak` and `soakMost`: as gore/surfaceBlood.ts `BleedWoundOptions` (a katana's wound: `bladeGash.ts` `bladeSoak`). */
    opts?: { normal?: THREE.Vector3; zone?: string; duration?: number; spurtPower?: number; soak?: number; soakMost?: number },
  ): void;
  /** Damps arterial spurt on the clutched bone and stains the clutching hand/forearm. */
  clutchWound?(char: CharacterInstance, heldBone: number | null, handBone?: number, forearmBone?: number): void;
  /** Currently sliding active ragdolls this frame, for continuous scrape loop audio. Reused objects; do not keep. */
  slidingRagdolls?(): readonly RagdollSlide[];
  /** Stops active bleeding emitters and spurts on `char` (dressed or cauterised); existing stains remain and dull. */
  stopBleed?(char: CharacterInstance, zone?: string): void;
  /** Soaks the floor-facing side of a downed, crawling, or resting body lying in wet blood. */
  soakPool?(char: CharacterInstance, floorY: number, amount?: number): void;
  /** True where the floor is currently wet with blood (pools, fresh bursts). */
  wetAt?(x: number, y: number, z: number, clearance?: number): boolean;
  /** A finite wet impression left by a supported liquid landing. */
  sheetDeposit?(point: THREE.Vector3, normal: THREE.Vector3, radius: number, ink: number,
    collider?: RAPIER.Collider | null, dose?: { remaining: number }): void;
  /** Drops any ragdoll, knockdown or surface-blood ownership for a character about to return to its pool. */
  releaseChar?(char: CharacterInstance): void;
  /** Registers a floor blood pool at (x, y, z) so footsteps, splashes and body soaking see it as wet blood. */
  poolBlood?(x: number, y: number, z: number, radius?: number): void;
  /** Extends nearby pre-spray held katana slices during an active combo swing/input so rapid follow-up slashes connect. */
  extendHeldSlices?(origin: THREE.Vector3, radius: number): void;
  /** Queries currently held (pre-slide, pre-spray-committed) sliced bodies within reach/cone of a katana swing. */
  queryHeldSlices?(origin: THREE.Vector3, dir: THREE.Vector3, range: number, minDot?: number): HeldSliceTarget[];
  /** Adds a follow-up cut plane onto a held sliced body (returns true when accepted and split). */
  addSliceCut?(handle: unknown, point: THREE.Vector3, normal: THREE.Vector3, damage: DamageInfo): boolean;
  /** Releases an externally held slice immediately, firing its multi-cut spray and parting all pieces at once. */
  releaseHeldSlice?(handle: unknown): boolean;
  /** Returns the handle of the most recently created HeldSlice, or null if none. */
  lastHeldSlice?(): unknown;
  /** Returns the number of cut planes currently stacked on `handle`, or 0 if released/unknown. */
  heldSliceCuts?(handle: unknown): number;
  /**
   * Stages a body's live armour plates / worn helmets ahead of the next `slice(char, ...)` call: crossed plates stay seated
   * through the hold and fire `onBurst` at parting; uncrossed plates ride their owning sliced piece so they never vanish.
   */
  queueSlicePlates?(char: CharacterInstance, plates: readonly SlicePlate[]): void;
  /**
   * Registers live armour plates / worn helmets on `char` so they remain damageable, locational-deformable,
   * and shootable/slashable off after death (`damageCorpse` and nearby blasts).
   */
  attachPlates?(char: CharacterInstance, plates: readonly CorpsePlate[]): void;
  /** Execution `faceDent` punch: knocks off headgear, swaps in the prebuilt caved-in face, pops left eyeball gib, returns dangling right eye mesh. */
  dentFace?(char: CharacterInstance, dir: THREE.Vector3, also?: readonly THREE.Object3D[]): { head: THREE.Mesh; danglingEye: THREE.Mesh; eyeGibs: number } | null;
  /** Execution `headChop`: his head split down the middle into two soft halves (gore/headCanyon.ts). */
  readonly canyon?: HeadCanyonGore;
  /** Execution `faceDent` knee burst: replaces head with custom kneeStump, launches skull/brain/eye pieces up and back, pours blood. */
  kneeBurstHead?(char: CharacterInstance, dir: THREE.Vector3, danglingEye?: THREE.Object3D | null): boolean;
  clear(): void;
}

/**
 * A head a downward blow burrows a canyon through (gore/headCanyon.ts): `prepare` ahead of the blow, `split` as it lands
 * (still looking whole, the helmet in two; `also`: plates fitted on his head), `carve` 0..1 from the crown to the tongue,
 * `open` to let the halves peel and flop, blood shoot out and the brain fall.
 */
export interface HeadCanyonGore {
  prepare(char: CharacterInstance): boolean;
  split(char: CharacterInstance, also?: readonly THREE.Object3D[]): boolean;
  carve(char: CharacterInstance, depth: number): void;
  open(char: CharacterInstance): void;
}

/** One live plate or worn helmet staged for `GoreSystem.queueSlicePlates`. */
export interface SlicePlate {
  readonly mesh: THREE.Mesh;
  readonly bone: number;
  readonly burst: boolean;
  readonly onBurst?: (clone: THREE.Mesh) => void;
}

/**
 * One live armour plate or worn helmet attached to a body via `GoreSystem.attachPlates` so it stays damageable,
 * deformable, and shootable/slashable/blastable off on the corpse.
 */
export interface CorpsePlate {
  /** Index matching `SurfaceImpact.part` (registered via `registerImpactPlate`). */
  readonly part: number;
  readonly bone: number;
  readonly helmet: boolean;
  readonly mesh: THREE.Mesh;
  /** Live remaining plate HP (shared with the enemy's `Plate` so prior combat wear carries onto the corpse). */
  readonly hp: number;
  /** Projects a world-space hit onto this plate's local face when `SurfaceImpact` wasn't supplied by `rayKit`. */
  contact?(worldPoint: THREE.Vector3, worldDir: THREE.Vector3, outLocalPoint: THREE.Vector3, outLocalNormal: THREE.Vector3): boolean;
  /**
   * Resolves a hit on this corpse plate: deforms vertices, deducts wear, and either buckles it or shoots/shatters it off.
   * Returns `{ through, broken }`; when `broken` or `through > 0`, `damageCorpse` lets remaining damage reach flesh below.
   */
  hit(damage: DamageInfo, localPoint: THREE.Vector3, localNormal: THREE.Vector3): { through: number; broken: boolean };
  /** Visual crossing after a flesh exit. The first contact already paid for the shot. */
  pierce?(point: THREE.Vector3, damage: DamageInfo): void;
  /** Applies blast wear/deformation along `dir` at scaled `strength` (0..1+). Returns true if the blast blew the plate off. */
  blast?(strength: number, dir: THREE.Vector3): boolean;
}

export interface HeldSliceTarget {
  readonly handle: unknown;
  readonly center: THREE.Vector3;
  readonly radius: number;
  readonly cuts: number;
  readonly maxCuts: number;
}

export interface CorpseHit {
  /** Only the intact body owns this contact. Detached pieces have no body. */
  body?: CharacterInstance;
  surface?: SurfaceImpact;
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  /** Opaque handle owned by GoreSystem. */
  handle: unknown;
  /** Bone struck, or -1 on a sliced half, which has no bones left. */
  bone: number;
  region: GoreRegion;
}

// ---------------------------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------------------------

export type MuzzleKind = 'dart' | 'smg' | 'rifle' | 'shotgun' | 'rocket' | 'autocannon' | 'plasma' | 'railgun' | 'minigun' | 'revolver' | 'flame' | 'enemy' | 'carbine' | 'carbineShort' | 'pistol' | 'sabot' | 'snipe' | 'quiver' | 'rotary' | 'hmg' | 'suppressed' | 'hypermag' | 'hypercomp' | 'mattock' | 'mattockSawn' | 'mattockLong' | 'mattockBrake' | 'mattockDuckbill' | 'mattockPound' | 'sprigAuto'
  // The AUGER's harmonica brake: the flash thrown out of both sides.
  | 'auger';
export type TracerKind = 'dart' | 'dartFast' | 'dartPyro' | 'piledriver' | 'piledriverRaufoss' | 'scout' | 'bullet' | 'heavy' | 'hellfire' | 'bloodthirst' | 'berserk' | 'plasma' | 'rail' | 'enemy' | 'carbine' | 'pistol' | 'sabot' | 'snipe' | 'ap' | 'hp' | 'plusP' | 'flechette' | 'api' | 'raufoss' | 'scoutLong' | 'needle' | 'dragon' | 'heatSlug' | 'heatSlugComp' | 'heatGhost'
  // The Mattock's own, one a load (fx/recipes/muzzle.ts TRACERS): buckshot, flechettes, the slug, the rubber round, the flash shell and Dragon's breath.
  | 'mattockBuck' | 'mattockDart' | 'mattockSlug' | 'mattockRubber' | 'mattockFlash' | 'mattockDragon'
  // The AUGER's (docs/proposals/auger.md): the fat pale-amber 20 mm shot and its fragments' short dull-orange streaks.
  | 'auger' | 'augerSpall'
  // The Trommel's tracer belt: every fifth round, a fat red-orange burn with an afterglow down its path and embers where it lands.
  | 'trommelTracer';
/** Metres per second for both the drawn thermobaric front and the band that throws bodies. */
export const THERMOBARIC_SPEED = 343;
/** Cause of a blast that is only the wave racing out from one: it breaks glass and props, never a framed building. */
export const PRESSURE_WAVE = 'pressure_wave';
export type ExplosionKind = 'rocket' | 'siege' | 'grenade' | 'hellfire' | 'hellfireBullet' | 'shell' | 'plasma' | 'plasmaBurst' | 'orbital' | 'lanceCombo' | 'lanceComboSticky' | 'lanceComboArc' | 'lanceComboImplosion' | 'enemy' | 'barrel' | 'nuke' | 'finisher' | 'howitzer' | 'thermobaric' | 'thermoRocket' | 'acid';
/** `jet`: the Quiver Tandem warhead's copper-white shaped-charge jet. */
export type BeamKind = 'rail' | 'lance' | 'laser' | 'sniper' | 'heal' | 'jet';
export type SlashKind = 'light' | 'heavy' | 'heavyCharged' | 'sweep' | 'finisher' | 'wave' | 'boost';
export type EmitterPreset =
  | 'stumpSpray' | 'bloodTrail' | 'flurryBloodTrail' | 'rocketTrail' | 'smokeTrail' | 'fireTrail' | 'sparkTrail'
  | 'shellTrail' | 'howitzerTrail' | 'hellfireTrail' | 'airstrikeTrail' | 'burning';

export interface ExplosionOptions {
  radius: number;
  kind?: ExplosionKind;
  /** A travelling front already owns the screen flash and shock rings for this nuke. */
  externalFront?: boolean;
  /** Scale the fireball out from its origin while the light clears. */
  revealBodies?: boolean;
  /** Multiplies particle counts and sizes. */
  scale?: number;
  /** Surface normal when the blast is on a wall, so the scorch lands there. */
  normal?: THREE.Vector3;
}

export interface EmitterHandle {
  stop(): void;
  readonly alive: boolean;
}

export type BloodPuffKind = 'bullet' | 'headshot' | 'headburst' | 'shotgun' | 'limb' | 'blowout' | 'gib';

/** What `fx.globBurst` throws. Metres, seconds, metres a second. */
export interface GlobBurst {
  count: number;
  /** Of the small fast ones; the big ones leave at `slow` of it (0.4). */
  speed: number;
  slow?: number;
  /** Radius of a usual glob. */
  size: number;
  /** Half angle of the cone, radians. */
  spread?: number;
  /** Added upward speed. */
  up?: number;
  /** Over how long they leave, and from how wide a place. */
  seconds?: number;
  width?: number;
  /** 0..1: how much slower the back of a rope leaves than its front. Long ropes near 1. */
  stretch?: number;
  leave?: number;
  lobes?: number;
  /** 0 dark venous .. 1 arterial. */
  tone?: number;
  /** How flat and ragged they start. */
  torn?: number;
  /** Of the stains, against a drop's own. */
  stain?: number;
  /** What the wound itself is moving at. */
  carry?: THREE.Vector3;
}
export type SliceFxKind = 'blood' | 'vaporize' | 'machine' | 'sooted';

/** A live socket for residual smoke. The point returned must be in world space. */
export type MuzzleSource = THREE.Object3D | {
  muzzle(out: THREE.Vector3, left?: boolean, barrel?: number): THREE.Vector3;
};

export type MuzzlePattern = 'piledriver' | 'brake' | 'figure8' | 'comp' | 'sabotStd' | 'sabotBrake' | 'awl50' | 'longBrake' | 'howitzer' | 'trommel12';

export interface MuzzleOptions {
  /** Times the flash's size: a gun whose muzzles lie right under the sight picture draws a small one while aimed. Unset: 1. */
  size?: number;
  /** Fired with a full-screen scope up: the light and a glow under the picture, none of the fire, which through the glass would fill it. */
  sight?: boolean;
  /** World-space blast at a Frame's gun, independent of handheld muzzle attachments. */
  frame?: 'rotary' | 'vulcan30' | 'cannon40' | 'howitzer105' | 'shotgun' | 'grenade' | 'cluster' | 'gatling';
  pattern?: MuzzlePattern;
  source?: MuzzleSource;
  left?: boolean;
  barrel?: number;
  /** Always use world depth, including within arm's reach of the camera. */
  world?: boolean;
  /** The caller already supplies the muzzle light. */
  externalLight?: boolean;
}

/** Pane-local outline of the plug that came out. With a frame, emit only the surviving annulus. */
export interface GlassRegion {
  rim: readonly THREE.Vector2[];
  frame?: readonly THREE.Vector2[];
}

export interface FxSystem extends GameSystem {
  /** Primes soft-depth defines and empty ring warm-ups during load so FX shaders compile off the main thread. */
  warm?(): void;
  /** Passing true draws it in the view scene with the weapon. Pass the muzzle in view-scene coordinates then. */
  muzzleFlash(position: THREE.Vector3, dir: THREE.Vector3, kind: MuzzleKind, options?: boolean | MuzzleOptions): void;
  /** Extra bloom for large distant flashes, without a second light or smoke emitter. */
  muzzleBloom?(at: THREE.Vector3, size: number, seconds: number, minPx: number, r: number, g: number, b: number): void;
  /** A hard, thin star in one colour for an instant: a glint big enough to be a signal, and gone before it hides anything. */
  star?(at: THREE.Vector3, size: number, seconds: number, color: THREE.ColorRepresentation, gain?: number, points?: number): void;
  tracer(from: THREE.Vector3, to: THREE.Vector3, kind: TracerKind): void;
  impact(position: THREE.Vector3, normal: THREE.Vector3, surface: ImpactSurface, scale?: number, face?: PenetrationFace): void;
  /** Tags what a round throws off a wall, so the bullet camera can take it back (`dropWallCapture`) and show it on its own clock (`film`). */
  beginWallCapture?(more?: number): number;
  endWallCapture?(): void;
  dropWallCapture?(tag: number): void;
  readonly film?: import('../fx/film').FilmFx;
  /** Local fibres, grit or embers. The hit is temporary. The optional attachment follows recoil. */
  castFlecks?(hit: WoundHit, body?: WoundAttachment): void;
  /** A nearby mark is being made under the centre of the screen on this tick. */
  readonly contactAtCenter?: boolean;
  /** Shards across the disappearing pane, in its own frame. */
  glassBreak?(center: THREE.Vector3, rotation: THREE.Quaternion, half: THREE.Vector3, impact?: THREE.Vector3, region?: GlassRegion): void;
  /**
   * A really hard kick landing on a man (fx/recipes/kickBurst.ts): a pop, a puff of cold dust blown on along `dir`, a ring of air
   * square to it and a few bits of grit at `position`, sized by the throw `speed` (m/s). False when its caps drew nothing.
   * With dust off only the air ring and grit remain.
   */
  kickBurst?(position: THREE.Vector3, dir: THREE.Vector3, speed: number, dust?: boolean): boolean;
  /**
   * Flying-knee shockwave (fx/recipes/explosions.ts `KNEE_BOOM`): a violently expanding wall of refracting air
   * (0 to ~4.5 m across in 0.12 s, fading out by 0.25 s) centred on the contact point, plus 2 floor dust rings when
   * within 1.2 m of the floor. The spinning back kick uses the wave alone with floor dust off.
   */
  kneeBoom?(position: THREE.Vector3, floorDust?: boolean): void;
  /** One frame of a fire extinguisher's jet from the nozzle to what it plays on (fx/recipes/foam.ts). */
  foam?(from: THREE.Vector3, to: THREE.Vector3): void;
  /** The Mattock slug stopped by the world: a small artillery-style burst of dirt, grit, chunks and dust (fx/recipes/slugImpact.ts). */
  slugImpact(position: THREE.Vector3, normal: THREE.Vector3, surface: ImpactSurface, scale?: number): void;
  /** The AUGER's 20 mm shot stopped by the world: the slug's burst at 1.6 times with steel sparks, a pale ring and a short light (fx/recipes/augerImpact.ts). */
  augerImpact(position: THREE.Vector3, normal: THREE.Vector3, surface: ImpactSurface): void;
  shellCasing(position: THREE.Vector3, velocity: THREE.Vector3, kind: 'pistol' | 'rifle' | 'shotgun' | 'cannon' | 'necked', soundOnly?: boolean): void;
  explosion(position: THREE.Vector3, options: ExplosionOptions): void;
  /** Quiver Micro and Nano use shell damage with a small visual pressure front. */
  thermoPulse?(position: THREE.Vector3, radius: number): void;
  /** The Guided Heavy Missile's blast, looks only (fx/recipes/heavyBlast.ts). */
  heavyBlast?(position: THREE.Vector3, scale?: number): void;
  /** Builds its fireball's texture and shader ahead of time. Free after the first call. */
  primeHeavyBlast?(): void;
  /** One length of that missile's exhaust, behind the nozzle. Called about 28 times a second. */
  heavyTrail?(position: THREE.Vector3, dir: THREE.Vector3): void;
  /** Brief air displacement around a thrusting blade. Radius in world metres. */
  thrust?(position: THREE.Vector3, dir: THREE.Vector3, radius: number): void;
  /** Wireframe shock ring, the original's signature accent. */
  ring(position: THREE.Vector3, dir: THREE.Vector3, color: THREE.ColorRepresentation, size?: number, style?: 'pressure'): void;
  /** Supersonic Mach condensation / pressure ring along a heavy shell's trajectory (105mm howitzer). */
  vaporRing?(position: THREE.Vector3, dir: THREE.Vector3, scale?: number, tracerLength?: number): void;
  /** Dragon's breath magnesium shotgun blast: fire tongue, wide bouncing spark shower, and room flash. */
  dragonBreath?(position: THREE.Vector3, dir: THREE.Vector3): void;
  sparks(position: THREE.Vector3, dir: THREE.Vector3, count: number, color?: THREE.ColorRepresentation): void;
  smoke(position: THREE.Vector3, color?: THREE.ColorRepresentation, size?: number, seconds?: number): void;
  /** The dust of a storey of a tall building landing here. `weight` about 0.5 to 1.5; `way` how it was moving, metres a second. `air`: not on a floor. */
  collapse?(position: THREE.Vector3, weight?: number, way?: THREE.Vector3, air?: boolean): void;

  /** Pressurised directional blood jet. */
  bloodJet(position: THREE.Vector3, dir: THREE.Vector3, intensity?: number): void;
  /** Short spurt on entry or withdrawal. The blade points inward. A scene can aim the jet past the hands with `out`. */
  bloodStab?(position: THREE.Vector3, into: THREE.Vector3, out?: THREE.Vector3): void;
  /** Small puff and short spray at a broken cheek or crushed face. */
  bloodPunch?(position: THREE.Vector3, outward: THREE.Vector3, crushed: boolean): void;
  /** Flat burst along the knife hand, with a short cloud behind the cut. */
  bloodChop?(position: THREE.Vector3, across: THREE.Vector3): void;
  /** Bullet-hit puff of blood. */
  bloodHit(position: THREE.Vector3, dir: THREE.Vector3, intensity?: number): void;
  /** Hanging red mist. */
  bloodMist(position: THREE.Vector3, size?: number, kind?: BloodPuffKind): void;
  /** Chunks and droplets used by a head bursting. */
  headBurst(position: THREE.Vector3, dir: THREE.Vector3): void;
  /** Whole-body gore burst used by gibs. */
  gibBurst(position: THREE.Vector3, dir: THREE.Vector3, force: number): void;
  /**
   * The exit spray of a hit, painting what is behind the body. `weight` 0..1 is the round's (`hitWeight` in
   * audio/reactions): a light round mists, a heavy one splashes; `radial` is a blast's burst. See docs/notes/fx.md.
   */
  bloodSpray?(position: THREE.Vector3, dir: THREE.Vector3, weight: number, radial?: boolean, random?: () => number): void;
  /** Heavy liquid globs out of a wound, real shapes that break up in the air and slap where they land (gore 14). */
  globBurst?(position: THREE.Vector3, dir: THREE.Vector3, burst: GlobBurst): void;
  /** Moves the wound end of a pouring stream (`FallTip`, kept by the caller) and lets fall what left it since. Width 0 stops it. */
  bloodFall?(tip: FallTip, at: THREE.Vector3, v: THREE.Vector3, across: THREE.Vector3, width: number, thick: number, tone?: number): void;
  /** The glob that flies to a stain already found and lays it on landing. False: nothing flew, lay the stain yourself. */
  globTo?(from: THREE.Vector3, point: THREE.Vector3, normal: THREE.Vector3, size: number): boolean;
  /** Draws a drop whose flight and stain are the caller's. */
  globDrop?(position: THREE.Vector3, velocity: THREE.Vector3, size: number, gravity: number): void;
  /** One drop falling from a wound or gib, leaving a small spot where it lands. `size` 1 is a plain drop. */
  bloodDrip?(position: THREE.Vector3, velocity?: THREE.Vector3, size?: number, released?: boolean, random?: () => number): void;
  /**
   * A strand of blood left in the path of a flying piece of a body at `position` moving at `velocity`: gore calls it every
   * few hundredths of a second for each piece in flight, and together they draw its arc. `size` 1 is a trunk piece's.
   */
  gibTrail?(position: THREE.Vector3, velocity: THREE.Vector3, size?: number): void;
  /**
   * The impact puff + spritz of a round or gore burst on flesh. `dir` is the round's or blast's; `weight` 0..1 sizes it;
   * `scale` multipliers size; `kind` chooses silhouette ('bullet', 'headshot', 'shotgun', 'blowout', 'gib').
   */
  bloodPuff?(position: THREE.Vector3, dir: THREE.Vector3, weight?: number, scale?: number, kind?: BloodPuffKind): void;
  /**
   * Immediate Beat 1 line-shaped puff/splatter along the exact cut chord (`segments`: 9-tuples from `planeSegments`,
   * `ax,ay,az, bx,by,bz, nx,ny,nz`). Non-blood kinds emit plasma/metal sparks or dry ash along the line.
   */
  sliceLinePuff?(segments: readonly number[], tangent: THREE.Vector3, normal: THREE.Vector3, kind?: SliceFxKind): void;
  /**
   * Beat 2 pre-separation pressurized arterial blood spray jets + crimson mist erupting outward along a sealed cut seam
   * right before held pieces slide apart. Non-blood kinds emit a crisp spark/ember pop instead.
   */
  sliceSeamSpray?(segments: readonly number[], normal: THREE.Vector3, kind?: SliceFxKind, scale?: number): void;
  /** Starts a fresh per-flurry shared floor stain budget at `origin` for `pieceCount` flying pieces. */
  beginFlurryStains?(origin: THREE.Vector3, pieceCount: number): void;
  /** Dense crimson hanging blood cloud (~1.5 m across at 1x) + 1-in-4 staining droplets at Knee Flurry release. */
  flurryReleasePuff?(position: THREE.Vector3, dir: THREE.Vector3, scale?: number): void;
  /** Short real-time blink afterimage/streak from `from` to `to` (e.g. Knee Flurry blink during 0.01x slow-mo). */
  blinkStreak?(from: THREE.Vector3, to: THREE.Vector3, duration?: number): void;
  /** First ground hit splash for a Knee Flurry piece under the shared flurry stain cap; returns true when budgeted. */
  flurryPieceLand?(position: THREE.Vector3, velocity: THREE.Vector3, floorY?: number): boolean;
  /** Floor decal stamped when a falling Knee Flurry blood ribbon glob reaches the floor under the shared cap. */
  flurryRibbonStain?(position: THREE.Vector3, velocity: THREE.Vector3, ribbonId?: number): boolean;
  /** Starts tagging newly allocated impact particles (blood, smoke, puffs, streaks, chips) for surgical despawn. */
  beginImpactCapture?(): number;
  /** Stops tagging new allocations for `tag`. Always pair with `beginImpactCapture` (e.g. in `finally`). */
  endImpactCapture?(tag: number): void;
  /** Immediately despawns every particle tagged by `tag`, leaving decals/stains and untagged scene FX untouched. */
  despawnImpactCapture?(tag: number): number;
  /** Smoothly fades out live impact shock rings tagged by `tag` over `fadeDuration` seconds of real time. */
  fadeImpactRings?(tag: number, fadeDuration: number): number;

  /** Continuous emitter that follows `target`. `preset` picks the look. */
  attachEmitter(target: THREE.Object3D, preset: EmitterPreset, offset?: THREE.Vector3, seconds?: number, dir?: THREE.Vector3): EmitterHandle;
  clear(): void;

  /** The first game's createExplosion: `count` opaque one-colour chips from a point, in a dome. */
  chips(position: THREE.Vector3, color: THREE.ColorRepresentation, count: number, hellfire?: boolean): void;
  /** Rail lines, the Orbital Lance, sniper lasers. Leaves by narrowing. */
  beam(from: THREE.Vector3, to: THREE.Vector3, kind: BeamKind, width?: number, seconds?: number): void;
  /** One lightning bolt with forks. */
  arc(from: THREE.Vector3, to: THREE.Vector3, color?: THREE.ColorRepresentation, seconds?: number, width?: number): void;
  /** Sword crescent on the plane through `center` with `normal`, sweeping `arc` radians from `startDir`. `bloodAt` in 0..1 turns the arc bloody from that fraction onward. */
  slash(center: THREE.Vector3, normal: THREE.Vector3, startDir: THREE.Vector3, arc: number, radius: number, kind?: SlashKind, bloodAt?: number): number | void;
  /** Marks an active sword crescent (returned by `slash`) bloody from normalized arc fraction `bloodAt` (0..1) onward. */
  stainSlash?(handle: number, bloodAt: number): void;
  /** One frame of flamethrower stream. Call every frame while firing. */
  flame(position: THREE.Vector3, dir: THREE.Vector3, intensity?: number): void;
  /** One nozzle of a jet pack: `count` short fire puffs along `dir`. The caller paces it. */
  jet?(position: THREE.Vector3, dir: THREE.Vector3, count?: number): void;
  /** A frozen body breaking apart. */
  frostShatter(position: THREE.Vector3, dir: THREE.Vector3, scale?: number): void;
  /** Hot flakes that rise and wander. */
  embers(position: THREE.Vector3, count: number, spread?: number): void;
  /** Low cold dust. Landing, slides and footfalls. */
  dust(position: THREE.Vector3, normal: THREE.Vector3, scale?: number): void;
  /** Loose sheets that flutter down and lie there, or tufts of stuffing. Absent on a build without them. */
  paper?(position: THREE.Vector3, velocity: THREE.Vector3, count: number, kind?: 'sheet' | 'tuft' | 'leaf', tint?: readonly [number, number, number], spread?: number): void;
  /** A faint veil of plaster dust off a wall, hanging a few seconds. Budgeted (fx/recipes/air.ts): many calls never make a fog. */
  haze?(position: THREE.Vector3, normal: THREE.Vector3, size?: number): void;
  /** `count` drops of a leak along `dir`; `wide` for a sprinkler's umbrella. The caller paces it. */
  water?(position: THREE.Vector3, dir: THREE.Vector3, count: number, speed: number, wide?: boolean): void;
  /** Fire put out by water: a white puff that climbs off it, `size` 1 for a desk's worth. */
  steam?(position: THREE.Vector3, size?: number): void;
  /** `litres` of water let go at once: a ragged sheet thrown out along `push`, ropes and drops of it, a crown on the floor and mist. */
  splash?(position: THREE.Vector3, push: THREE.Vector3, litres: number): void;
  /** Ground slam shockwave. `impact` is about 0..1. */
  slam(position: THREE.Vector3, impact: number): void;
  dashStreaks(position: THREE.Vector3, dir: THREE.Vector3): void;
  /**
   * A shot cut by the katana's guard at `position`: its two glowing halves fly on along `dir` (the way the shot was going),
   * 15 degrees apart, past the player, and fade (fx/recipes/halves.ts). They hurt nothing and leave no marks.
   */
  bulletHalves?(position: THREE.Vector3, dir: THREE.Vector3, parry?: boolean): void;
  jumpPad(position: THREE.Vector3, normal: THREE.Vector3, color?: THREE.ColorRepresentation): void;
  pickupSparkle(position: THREE.Vector3, color?: THREE.ColorRepresentation): void;
  spawnIn(position: THREE.Vector3, color?: THREE.ColorRepresentation, height?: number): void;
  wallSparks(position: THREE.Vector3, normal: THREE.Vector3, along: THREE.Vector3): void;
  /** Blood drops on the camera lens for a point-blank kill. `amount` is 0..1. */
  lensBlood(amount: number): void;
  /** Hot-air distortion over a point for `seconds`. */
  heatShimmer(position: THREE.Vector3, radius: number, seconds: number): void;
  /**
   * A small cannon round going off on `normal`: a hot star, a pop of fire the size of a grapefruit, sparks and a puff of dust.
   * A few dozen particles and one short light, made to be fired tens of times a second. `onBody`: it struck somebody,
   * so there is no dust, no chips and no scorch, only a smaller flash and a few sparks. Optional so a stand-in need not have it.
   */
  burst?(position: THREE.Vector3, normal: THREE.Vector3, scale?: number, onBody?: boolean): void;
  /** Energy drawn in: `count` hot slivers from up to `reach` metres all round `to`, each arriving there as it dies. */
  inhale?(to: THREE.Vector3, reach: number, count: number, color?: THREE.ColorRepresentation): void;
  /**
   * The Kiln's stream this frame: `count` points of the napalm chain, newest first, 6 floats each (x, y, z, age, texture
   * coordinate, 1 where a strand starts; see weapons/Flames). Drawn until the next call. 0 hides it.
   */
  hose?(chain: Float32Array, count: number): void;
  /**
   * Gore's arterial spurts this frame, as `hose` with a 7th float per point (`push`, pulse pressure for rope width):
   * every strand in one chain, drawn in lit arterial blood until the next call.
   */
  bloodHose?(chain: Float32Array, count: number): void;
  /** One bright arterial drop shed from an arterial jet (tears, aged tail, underside dribble); flies, lands and stains. */
  bloodJetDrop?(position: THREE.Vector3, velocity: THREE.Vector3, size?: number, floor?: number): void;
  /** One faint short arterial mist puff at a spurt wound on a strong systolic beat. */
  bloodJetMist?(position: THREE.Vector3, dir: THREE.Vector3, strength?: number): void;
  /** Tiny capped crown of fine droplets when a pour drop or continuous stream hits a floor pool (no stray floor stains). */
  bloodPourSplash?(position: THREE.Vector3, isStream?: boolean): void;
  /** One frame of a burning napalm patch on `normal`. `heat` 0..1 thins it as it dies down. */
  napalm?(position: THREE.Vector3, normal: THREE.Vector3, radius: number, heat: number): void;
  /** A glob of napalm splashing on a surface. */
  napalmSplash?(position: THREE.Vector3, normal: THREE.Vector3): void;
  /** The Kiln's fitted fuels (weapons/kilnMods.ts `FUEL`): gel splatter or thermite spark burst on a glob landing. */
  kilnSplash?(position: THREE.Vector3, normal: THREE.Vector3, fuel: 0 | 1 | 2): void;
  /** One frame of a gel (1) or thermite (2) burning pool over the napalm bed: dark oil smoke, or white-gold sparks and steam. */
  kilnPatch?(position: THREE.Vector3, normal: THREE.Vector3, radius: number, heat: number, fuel: 0 | 1 | 2): void;
  /**
   * Fire on a body, a piece at a time, paced by gore's fire (gore/fire.ts): one lick of flame `size` metres across at a
   * point (`heat` 0..1, a dying fire is shorter and redder), a thread of smoke off what smoulders, the glow a fire throws
   * on the floor under it, and a spark spat out of it.
   */
  flameLick?(position: THREE.Vector3, size: number, heat?: number): void;
  /** `close`: a short pale puff at the player's own hands, drifting that way (m/s). */
  smokeWisp?(position: THREE.Vector3, size: number, strength?: number, close?: THREE.Vector3): void;
  fireGlow?(position: THREE.Vector3, radius: number, strength?: number): void;
  fireSpit?(position: THREE.Vector3, floor?: number): void;
  /**
   * What a burnt body gives off where it is struck, in place of blood: soft flakes of ash and a breath of soot that drift
   * up and go. `size` 1 is a round's worth; `heat` 0..1 how hot the body still is (a few flakes glow while it is).
   */
  ashFlakes?(position: THREE.Vector3, size: number, heat: number): void;
  /** Pale flecks of bone knocked out of a body by a heavy hit: `count` of them, most on along `dir` (fx/recipes/bone.ts). */
  boneFlecks?(position: THREE.Vector3, dir: THREE.Vector3, count: number): void;
  /**
   * White phosphorus burning on a body (gore/phosphorus.ts): a white-hot dot `size` metres in radius living `life` seconds;
   * a spit of `count` short white sparks thrown out along `out` that bounce off `floor`; a puff of thick white smoke.
   */
  phosSpeck?(position: THREE.Vector3, size: number, heat: number, life: number): void;
  phosSpit?(position: THREE.Vector3, out: THREE.Vector3, count: number, floor?: number): void;
  phosSmoke?(position: THREE.Vector3, size: number): void;
  /** Flying-knee flight trail (vapor contrail, faint sonic rings, smoke wisps) following `char` on world time. */
  kneeTrail?(char: CharacterInstance): void;
  /** Stops emission on `char`'s flying-knee trail (e.g. on wall splat); already-drawn vapor fades naturally. */
  kneeTrailStop?(char: CharacterInstance): void;
  /** Debug/test counters for the flying-knee flight trail. */
  kneeTrailStats?(): {
    activeSlots: number;
    emittingSlots: number;
    totalStarted: number;
    totalStopped: number;
    totalRings: number;
    totalSmoke: number;
    visibleLength: number;
    peakSpeed: number;
    lastFlightAge: number;
    lastRings: number;
    lastStopReason: string;
  };
}

// ---------------------------------------------------------------------------------------------
// Audio
// ---------------------------------------------------------------------------------------------

export interface PlayOptions {
  /** World position for 3D sound. Omit for a 2D sound. */
  position?: THREE.Vector3;
  /** Bypass the room send for a cue that must end without a reverb tail. */
  dry?: boolean;
  volume?: number;
  /** Multiplies pitch. Use `pitchJitter` for random variation. */
  pitch?: number;
  pitchJitter?: number;
  /** Use the mixer's private stream for this voice's sample and pitch. */
  localVariation?: boolean;
  /** When true, the sound ignores slow-mo pitch changes. */
  unaffectedByTime?: boolean;
  /** Seconds to skip at the start of the sample. */
  offset?: number;
  /** Seconds to wait before starting, scheduled on the audio clock. */
  delay?: number;
  /** Cuts the sound after this many seconds with a short fade. */
  duration?: number;
  /** Which take of a sound with several to play (wrapped to the count). Omit for a random one, never the last one again. */
  variant?: number;
}

export type MusicState = 'menu' | 'easy' | 'hard' | 'outpost' | 'commander';

export interface LoopOptions {
  /** World position for 3D sound. Omit for a 2D sound. */
  position?: THREE.Vector3;
  volume?: number;
  pitch?: number;
  /** Use the mixer's private stream for this loop's sample and pitch. */
  localVariation?: boolean;
  /** Seconds to fade in. Defaults to the catalogue's value for the id. */
  fadeIn?: number;
  unaffectedByTime?: boolean;
  /** Bends pitch as the sound moves relative to the listener. For fast things driven by setPosition. */
  doppler?: boolean;
  /** Which take of a sound with several to play (wrapped to the count). Omit for a random one. */
  variant?: number;
}

/**
 * What is burning, for the fire sounds round it (audio/fireBeds.ts): white phosphorus, napalm, ordinary fire, and the
 * flesh of a burning or smouldering body.
 */
export type FireBedKind = 'wp' | 'napalm' | 'fire' | 'flesh';
/** What a body burns with, for its sound (`EnemyInstance.burnKind`). */
export type BurnKind = 'fire' | 'napalm' | 'wp';

/** A running looped sound. Every method is safe after it stops, or if it was evicted. */
export interface LoopHandle {
  readonly alive: boolean;
  setVolume(volume: number, seconds?: number): void;
  setPitch(pitch: number, seconds?: number): void;
  setPosition(position: THREE.Vector3): void;
  /** Fades out over `seconds`, then frees the voice. */
  stop(seconds?: number): void;
}

/** One sample in a layered sound. All layers start on the same audio frame. */
export interface SoundLayer {
  id: string;
  volume?: number;
  pitch?: number;
  offset?: number;
  delay?: number;
  duration?: number;
}

export interface AudioPlayHandle {
  /** AudioContext.currentTime at which the one-shot was scheduled to start. */
  readonly startedAt: number;
  /** Move a spatial one-shot with its source while it plays. */
  setPosition?(position: THREE.Vector3): void;
  /** Fade out over `fadeSeconds`, or pass zero for an immediate cut. Safe to call twice. */
  stop(fadeSeconds?: number): void;
}

export interface AudioSystem extends GameSystem {
  /** Settles when the effects bank has finished preparing samples, rooms and synthesized sounds. */
  readonly ready?: Promise<void>;
  /** Plays a sound by its id, e.g. 'smg_fire'. Unknown ids log once and do nothing. */
  play(id: string, options?: PlayOptions): void;
  /** Starts a one-shot and returns its scheduled audio-clock start time and a stop handle, or null if it could not start. */
  playTracked?(id: string, options?: PlayOptions): AudioPlayHandle | null;
  /** Picks a random id from the list. */
  playOneOf(ids: readonly string[], options?: PlayOptions): void;
  setListener(position: THREE.Vector3, forward: THREE.Vector3, up: THREE.Vector3): void;
  music(state: MusicState): void;
  setVolumes(master: number, sfx: number, music: number): void;
  /** Must be called from a user gesture. */
  unlock(): void;
  /** Starts a controllable looped sound. Unknown ids return a dead handle. */
  startLoop(id: string, options?: LoopOptions): LoopHandle;
  /**
   * Seconds on the audio clock (the context's `currentTime`), for a caller that places sounds on it with `delay`. It moves in
   * render chunks, not with the frame. Absent or negative: no clock (tests, no context yet).
   */
  clock?(): number;
  /** Plays several sounds on the same audio frame. `options` apply to the whole stack. */
  layer(layers: readonly SoundLayer[], options?: PlayOptions): void;
  /** Dips the music by `amount` (0..1) for `seconds`. Big sounds already do this themselves. */
  duck(amount: number, seconds: number): void;
  /** True when `id` resolves to a sound. */
  has(id: string): boolean;
  /**
   * Something is burning at `position` this frame: say so every frame it does. `key` is the same object each frame (the
   * cloud, the cell cluster, the body). Only the nearest few of each kind are heard (audio/fireBeds.ts), and one not told
   * of for a moment goes quiet. `level` 0..1. Optional so a stand-in need not have it.
   */
  fireBed?(kind: FireBedKind, key: object, position: THREE.Vector3, level: number): void;
}

// ---------------------------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------------------------

export type Action =
  | 'forward' | 'back' | 'left' | 'right' | 'jump' | 'dash' | 'slide' | 'fire' | 'aim' | 'reload'
  | 'melee' | 'grenade' | 'interact' | 'dropWeapon' | 'weaponNext' | 'weaponPrev' | 'weaponLast'
  | 'weapon1' | 'weapon2' | 'weapon3' | 'weapon4' | 'weapon5' | 'weapon6' | 'weapon7' | 'weapon8' | 'weapon9' | 'weapon0'
  | 'streak' | 'callinWarthog' | 'callinDoorGunner' | 'callinChopper' | 'callinOrbital' | 'callinAc130' | 'callinBlackSun' | 'callinNuke' | 'callinSentry' | 'callinFrame' | 'sonar' | 'stim'
  | 'nextWave' | 'ping' | 'showMarkers' | 'vehicleVision' | 'pause' | 'scoreboard' | 'debugFps' | 'debugOverlay';

export interface InputSystem extends GameSystem {
  isDown(action: Action): boolean;
  /** True for the single frame the action was pressed. */
  pressed(action: Action): boolean;
  released(action: Action): boolean;
  /** Mouse motion since the last call, in pixels, with sensitivity not applied. */
  consumeLook(): { x: number; y: number };
  /** Wheel notches since the last call. */
  consumeWheel(): number;
  requestLock(): void;
  releaseLock(): void;
  readonly locked: boolean;
  /** The lock can be asked back without a click or a key (input/index.ts). Absent: assume it cannot. */
  readonly relockFree?: boolean;
  /** Increments whenever a pointer lock request is refused by the browser (after any unadjustedMovement fallback). */
  readonly lockFailures?: number;
  /** Bots and tests drive the game through these. They bypass pointer lock. */
  simulate(action: Action, down: boolean): void;
  simulateLook(dx: number, dy: number): void;
  /** Called by Game at the end of each frame. */
  endFrame(): void;
  /**
   * The look motion of this frame, in pixels, for anything other than the player: weapon sway, sword direction.
   * Reading it consumes nothing. PlayerSystem is the only caller of consumeLook, so this is valid after it runs.
   */
  readonly frameLook: { readonly x: number; readonly y: number };
  /** The codes bound to an action, for menus. */
  bindingsFor(action: Action): readonly string[];
  /** Short text for an action's first binding, for prompts. */
  labelFor(action: Action): string;
  /** Replaces an action's bindings and saves them to localStorage. */
  rebind(action: Action, codes: readonly string[]): void;
  /** Other actions already using `code`. */
  conflicts(code: string, except?: Action): Action[];
  resetBindings(): void;
  /** The next key, button or wheel notch goes to `callback` instead of the game. Esc gives null. */
  captureNext(callback: (code: string | null) => void): void;
}

// ---------------------------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------------------------

/** A view that is not the player's: a gunner's seat. The owner rewrites it every frame, and the rig adds shake and kicks. */
export interface SeatView {
  position: THREE.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  /** Multiplies every shake that arrives while this view is up. */
  shake: number;
}

export interface CameraRig extends GameSystem {
  /** Scale of extra movement bob, roll, shake and field-of-view changes, from 0 to 1. */
  movementMotion?: number;
  /** Adds shake. Trauma is squared into amplitude and decays over time. */
  addTrauma(amount: number): void;
  /** Instant view kick in radians that springs back. */
  kick(pitch: number, yaw: number, roll?: number): void;
  /** Temporary FOV offset in degrees. */
  fovPunch(degrees: number, seconds: number): void;
  /** Immediately zeroes camera roll (slide, wall-run, kick roll, shake roll) for clean blink framing. */
  clearRoll?(): void;
  /**
   * The camera's height moved `metres` (+ up, - down) and back over `seconds`: there in the first quarter, eased back over
   * the rest. Position only: the aim does not move. Optional so stand-in rigs need not carry it.
   */
  lift?(metres: number, seconds: number): void;
  /**
   * The view turned `pitch` and `yaw` radians (+ up, + left) and back over `seconds`, in the same shape as `lift`: a held
   * turn that follows a move (the leg sweep's swing with the boot), where `kick` snaps back within a tenth of a second.
   * With 'spin', reach yaw at peakAt seconds (default: the end). Any travel beyond ±2π unwinds over the
   * remaining time. The player's aim stays independent.
   */
  turn?(pitch: number, yaw: number, seconds: number, yawMode?: 'spin', peakAt?: number): void;
  /**
   * Follows a path of [pitch, yaw, roll (radians), height (metres)] on the player's clock, on top of the look, to its end. One at
   * a time: a new one takes over from wherever the last had the view. `mirror` -1 flips yaw and roll.
   */
  path?(track: Track, mirror?: 1 | -1): void;
  /** Continuous FOV override for scopes; null restores it. */
  setZoom(fov: number | null): void;
  /**
   * Aim down sights, already blended by the weapon: `fovScale` multiplies the composed FOV, `lookScale` the mouse. 1, 1 is
   * hip fire. `focus` is the held-breath zoom's further magnification (weapons/adsZoom.ts), 1 for none. Optional so stand-in
   * camera rigs need not carry it.
   */
  setAim?(fovScale: number, lookScale: number, focus?: number): void;
  /** The world FOV as last composed, in degrees. */
  readonly fov: number;
  /** Player-facing FOV setting. Speed, punches and zoom are composed on top of it. */
  setBaseFov(degrees: number): void;
  /** Hands the view to a seat. Null gives it back to the player, exactly as it was left. */
  setSeat(view: SeatView | null): void;
  /**
   * Puts the camera on the seat now. A seat moves fast and fires before the rig's turn in the frame, and anything that
   * reads the camera for a shot, as a muzzle flash does, would otherwise get last frame's.
   */
  syncSeat(): void;
}

export interface PlayerDamage {
  amount: number;
  /** Where the damage came from, for the hit indicator. */
  from?: THREE.Vector3;
  type: DamageType | 'contact' | 'hazard';
  source: string;
}

/** One word for what the player is doing, for HUD, animation and style scoring. */
export type PlayerMoveState = 'ground' | 'crouch' | 'air' | 'slide' | 'dash' | 'wallrun' | 'mantle' | 'vault' | 'slam' | 'climb' | 'cling' | 'hang' | 'pipe' | 'roll' | 'perch' | 'dead';

/**
 * What a move does to the player's own body in first person, from `src/player/moveAnim.ts`. Radians and meters in view
 * space. There is no pitch or yaw on the camera here, because shots leave along the look.
 */
/** Where a hand or a boot is in the world while it is on something: the middle of the palm or the sole. */
export interface LimbHold {
  /** False when nothing holds it. The rest is then stale. */
  readonly on: boolean;
  readonly p: THREE.Vector3;
  /** Out of the surface: the way the back of the hand, or the instep, faces. */
  readonly back: THREE.Vector3;
  /** The way the fingers, or the toes, run. */
  readonly along: THREE.Vector3;
  /** 0 flat, 1 closed round it. */
  readonly curl: number;
  /** A hand just under the edge of the picture is kept at it: on a low ledge the pull is what is seen, not the empty stone. */
  readonly keep: boolean;
}

/** The body on a wall, a lip or a pole, from `src/player/holds.ts`. World space, for the frame's `player.position`. */
export interface BodyHolds {
  readonly handL: LimbHold;
  readonly handR: LimbHold;
  readonly footL: LimbHold;
  readonly footR: LimbHold;
  readonly hip: THREE.Vector3;
  /** The body's own right, which is not the view's. */
  readonly side: THREE.Vector3;
}

export interface MovePose {
  readonly camRoll: number;
  readonly camX: number;
  readonly camY: number;
  readonly gunX: number;
  readonly gunY: number;
  readonly gunZ: number;
  readonly gunPitch: number;
  readonly gunYaw: number;
  readonly gunRoll: number;
  /** How much of the left hand the move owns, and where it wants the wrist. Euler YXZ. */
  readonly handW: number;
  readonly handX: number;
  readonly handY: number;
  readonly handZ: number;
  readonly handPitch: number;
  readonly handYaw: number;
  readonly handRoll: number;
  /** 0 keeps the weapon's fingers, 1 is a flat palm. */
  readonly handOpen: number;
  /** Curl around a lip or pole. The second palm joins only during two-handed pulls. */
  readonly handCurl?: number;
  readonly pullHand?: Readonly<{ weight: number; x: number; y: number; z: number; pitch: number; yaw: number; curl: number }>;
  /** -1 `hand*` is the left hand; +1 it is the right hand, posed as the left one and mirrored by the rig. */
  readonly handSide: number;
  /** 0..1: how far the gun has passed to the left hand, for a wall on the right. */
  readonly swap: number;
  /** The real places the hands and boots are on, and how much of `hand*` they are in place of (0..1). */
  readonly holds?: BodyHolds | null;
  readonly holdW?: number;
  /** Over the shoulder: pitch and roll of the head on top of the look, radians. Nothing can be fired while it is not 0. */
  readonly tumble?: number;
  readonly tumbleRoll?: number;
  /** 0 none, 1 slide, 2 vault, 3 on `holds`, 4 a landing roll. */
  readonly legsMode: number;
  readonly legsW: number;
  readonly legsPhase: number;
}

export interface PlayerSystem extends GameSystem {
  /** Send the mantle pose while carried to the rear hatch. */
  boardingFrame?: boolean;
  /** Feet position. */
  readonly position: THREE.Vector3;
  /** Camera position after the view offsets, before shake. */
  readonly eye: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  /** Unit look direction. */
  readonly forward: THREE.Vector3;
  yaw: number;
  pitch: number;
  health: number;
  maxHealth: number;
  armor: number;
  readonly armorCap?: number;
  readonly grounded: boolean;
  readonly sliding: boolean;
  readonly wallRunning: boolean;
  readonly dashing: boolean;
  readonly alive: boolean;
  /** Multiplier on move speed. Perks and powerups write to this through `modifiers`. */
  modifiers: PlayerModifiers;
  takeDamage(damage: PlayerDamage): void;
  /** With `overheal` true, health may rise past max, as Mega Health does. */
  heal(amount: number, overheal?: boolean): void;
  addArmor(amount: number): void;
  /** Replaces vertical speed and adds horizontal speed, as jump pads and blasts do. */
  launch(velocity: THREE.Vector3, fixedImpulse?: boolean): void;
  /** Places the player, clearing motion. */
  teleport(position: THREE.Vector3, yaw?: number): void;
  /** Instant blink to `position` aimed at `(yaw, pitch)`, clearing motion/roll and setting eye height. */
  blinkPose?(position: THREE.Vector3, yaw: number, pitch: number, eyeHeight?: number): void;
  /** Increments on a teleport, including relocations too short to infer from position. */
  readonly teleportRevision?: number;
  /** Adds velocity on all axes, for blasts that should stack with a jump rather than replace it. */
  push(velocity: THREE.Vector3): void;
  /**
   * The wall the body is on (a wall run, a climb or a cling): its unit normal, out of the wall and flat, into `out`. False on
   * no wall. Optional so stand-in players need not carry it.
   */
  wallOut?(out: THREE.Vector3): boolean;
  /**
   * Off the wall with a kick (weapons/melee/Kick.ts): lets go as a wall jump does (that wall is spent until landing), sets the
   * velocity to `velocity`, and when `face` is given turns the view to it (flat) over `turnSeconds` (default the wall jump's
   * turn), mouse on top.
   */
  kickOffWall?(velocity: THREE.Vector3, face?: THREE.Vector3, turnSeconds?: number): void;
  /** Horizontal speed in m/s. */
  readonly speed: number;
  readonly state: PlayerMoveState;
  readonly crouched: boolean;
  readonly slamming: boolean;
  readonly mantling: boolean;
  /** Going over cover. Optional so stand-in players need not carry it. */
  readonly vaulting?: boolean;
  /** 0 to 1 through a mantle; optional so stand-in players need not carry it. */
  readonly mantleProgress?: number;
  /** The top of the ledge being mantled (world y). */
  readonly mantleTopY?: number;
  /** 0 to 1 through a vault. */
  readonly vaultProgress?: number;
  /** On a wall, climbing it. */
  readonly climbing?: boolean;
  /** On a wall, clinging to it. */
  readonly clinging?: boolean;
  /** The Jump Jet implant is fitted. */
  readonly jumpJet?: boolean;
  /** Jet fuel left, seconds. */
  readonly jetFuel?: number;
  /**
   * Kicks-and-parkour plan (docs/proposals/kick-parkour.md): a landed kick gives back a dash charge, the double jump, a third
   * of the jet's fuel, the spent wall and the slide boost.
   */
  refillMoves?(): void;
  /** A kick just landed: a jump in the next 0.25 s springs off the body. */
  kickContact?(): void;
  /**
   * A dash-like lunge along (`dirX`, `dirZ`) at `speed` for `seconds`, spending no charge and sending no `player:dashed`.
   * `exit` is the flat speed left when it ends (a dash's own when not given).
   */
  kickLunge?(dirX: number, dirZ: number, speed: number, seconds: number, exit?: number): void;
  /**
   * A 3D dash-like lunge along (`dirX`, `dirY`, `dirZ`) at `speed` for `seconds`, spending no charge and sending no
   * `player:dashed`. Used by the Jump-Jet Boost Slash to accelerate along the full 3D cursor aim (upward, downward, or level).
   */
  boostLunge?(dirX: number, dirY: number, dirZ: number, speed: number, seconds: number, exit?: number): void;
  /** A scripted arc over a man whose centre is `over`, clearing `topY`. False when there is no room. */
  hopOver?(over: THREE.Vector3, topY: number): boolean;
  /** Burns `seconds` of jet fuel at once for the boost kick. False when there is under 0.5 s. */
  jetBoost?(seconds: number): boolean;
  /** Hanging from a ledge by the hands, gun out (parkour expansion). Optional so stand-in players need not carry it. */
  readonly hanging?: boolean;
  /** Hanging and popped up over the lip to look and shoot over it. */
  readonly peeking?: boolean;
  /** On a pipe or a narrow column. */
  readonly pipeClimbing?: boolean;
  /** Going over the shoulder on a landing, and 0 to 1 through it. */
  readonly rolling?: boolean;
  readonly rollProgress?: number;
  /** Crouched on top of a post. It counts as ground. */
  readonly perching?: boolean;
  /** True from a springboard off an enemy until the player's next update. */
  readonly sprung?: boolean;
  /** Diving onto a man below to finish him (air assassination, parkour phase 2). Optional so stand-in players need not carry it. */
  readonly dropAssassinating?: boolean;
  /** The first-person body layer. Absent on stand-in players, and consumers then add nothing. */
  readonly moveAnim?: MovePose;
  /** 0 to 2, fractional while recharging. */
  readonly dashCharges: number;
  /** What the feet last touched, for footsteps. */
  readonly groundSurface: SurfaceKind;
  /** -1 running on a wall to the left of the view, +1 to the right, 0 not wall running. */
  readonly wallSide: number;
  /** The same for a wall about to be run on: the camera leans into it before the feet are there. */
  readonly wallSoon?: number;
  /** Footstep clock. Whole numbers are foot plants; it only advances with real distance on the ground or a wall. */
  readonly stridePhase: number;
  /** Radians of look per pixel. A player setting. */
  sensitivity: number;
  invertY: boolean;
  /** Multiplier on mouse look. CameraRig writes it so scoped aim keeps the same on-screen speed. */
  lookScale: number;
  /** True while the body waits on the ground for a seat to end. */
  readonly parked: boolean;
  /** Asked before every hit. Returning true means something else took it. */
  interceptor: ((damage: PlayerDamage) => boolean) | null;
  /**
   * Puts the body at `feet` and holds it there: no input, no motion, and nothing can touch it. The view is kept.
   * `exposed` still lets hits through, for a gun on the ground with the player standing at it.
   */
  park(feet: THREE.Vector3, exposed?: boolean): void;
  /** Gives the body back, still untouchable for `grace` seconds, because whatever came for it is standing round it. */
  unpark(grace: number): void;
  /**
   * Moves a parked body with whatever it is parked in, every frame: the Frame's cockpit. Nothing else changes, as `park`
   * clears input and resets the body layer. Does nothing to a body that is not parked.
   */
  carry(feet: THREE.Vector3): void;
}

export interface PlayerModifiers {
  speed: number;
  jump: number;
  damageTaken: number;
  invulnerable: boolean;
  /** Skyfall: dashes in the air spend no charge. */
  infiniteDash: boolean;
}

// ---------------------------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------------------------

export interface SpawnPoint {
  position: THREE.Vector3;
  zone: string;
  /** 'ground' for walkers, 'air' for flyers, 'gate' for scripted entrances. */
  kind: 'ground' | 'air' | 'gate';
}

export interface MapZone {
  id: string;
  name: string;
  bounds: THREE.Box3;
}

export interface NavQuery {
  /** Steering direction from `position` toward the shared target. Writes to `out` and returns false if off the graph. */
  flowDirection(position: THREE.Vector3, out: THREE.Vector3): boolean;
  /** Path distance to the target in meters, or Infinity. */
  pathDistance(position: THREE.Vector3): number;
  /** Sets the point every flow field heads to. Normally the player. Recomputed in time slices. */
  setTarget(position: THREE.Vector3): void;
  /** Nearest walkable point, or null when none is within `maxDist`. */
  nearest(position: THREE.Vector3, maxDist: number, out: THREE.Vector3): boolean;
  /** Ground height below a point, or NaN. `solid`: which colliders are ground; an asker leaves its own hull out. */
  groundHeight(x: number, y: number, z: number, solid?: (collider: RAPIER.Collider) => boolean): number;
  /**
   * First non-walk link within `hops` steps along the flow. Writes its landing point to `out`.
   * 'drop' needs nothing, a walker just runs off the edge. 'jump' and 'pad' need a leap toward `out`.
   */
  linkAhead(position: THREE.Vector3, out: THREE.Vector3, hops?: number): NavLinkKind;
}

/** How a nav link is crossed. */
export type NavLinkKind = 'walk' | 'drop' | 'jump' | 'pad';

export interface MinimapData {
  /** Pre-rendered top-down map. */
  image: HTMLCanvasElement;
  bounds: THREE.Box3;
}

export interface WorldSystem extends GameSystem {
  /** Some ground arenas have additional airspace over the surrounding terrain. */
  readonly flightBounds?: THREE.Box3;
  readonly bounds: THREE.Box3;
  readonly zones: readonly MapZone[];
  readonly playerSpawns: readonly { position: THREE.Vector3; yaw: number }[];
  readonly spawnPoints: readonly SpawnPoint[];
  /** Candidate spots for pickups and powerups. */
  readonly pickupSpots: readonly THREE.Vector3[];
  /** Hidden pickups, each there once a run. */
  readonly stashes?: readonly { kind: 'megaHealth' | 'heavyArmor'; position: readonly [number, number, number] }[];
  readonly nav: NavQuery;
  /** Goes up whenever a floor has gone from under whatever stood on it (a building that comes apart). */
  readonly lostFloors?: number;
  readonly minimap: MinimapData;
  /** Builds everything once. The optional callback runs after navigation is ready,
   * alongside the light bake. Both finish before the final scene compile. */
  build(onProgress?: (fraction: number, label: string) => void, onMapReady?: () => Promise<void>): Promise<void>;
  zoneAt(position: THREE.Vector3): MapZone | null;
  /** Interactive map objects. See WorldObjects. */
  readonly objects: WorldObjects;
  /** The map has buildings that come down and can be put back with `restore`. */
  readonly restorable?: boolean;
  /** Puts the whole map back as it was built, under the run as it is, and moves whoever would be inside a wall. One long frame: cover it. */
  restore?(): void;
}

export type HazardKind = 'lava' | 'crusher' | 'electric' | 'fall';

/** What a position is standing in. Shared object, read it immediately. */
export interface HazardState {
  kind: HazardKind;
  /** Damage per second of world time. */
  dps: number;
  /** True when contact is instant death. */
  lethal: boolean;
}

export type ReactorState = 'stable' | 'unstable' | 'critical';

/** How far a wall has worn. Gates and shacks skip `damaged`: a gate is shut or blown, a shack standing or flat. */
export type StructureStage = 'intact' | 'damaged' | 'breached';

/** A wall segment, gate, shack, market stall or pillar that blasts wear down and repairs put back. src/world/structures.ts builds them. */
export interface Structure {
  readonly id: number;
  readonly kind: 'wall' | 'gate' | 'shack' | 'stall' | 'pillar';
  readonly stage: StructureStage;
  /** Health left in this stage, and what the stage starts with. Zero once breached. */
  readonly health: number;
  readonly maxHealth: number;
  /** 0..1 through a repair, or -1 when none is under way. Any damage stops it. */
  readonly repairing: number;
  /** Takes it up one stage over `seconds` (or tops up a chipped one). False when it is already whole or under repair. */
  repair(seconds?: number): boolean;
  /** Called on every change of stage, by damage or repair. Returns the unsubscribe. */
  onStageChange(fn: (stage: StructureStage, from: StructureStage) => void): () => void;
}

/** Material armor tier for structural destruction: 0 timber, 1 masonry, 2 heavy industrial, 3 reinforced concrete. */
export type DestructionTier = 0 | 1 | 2 | 3;

/** Physical structural material governing weapon/vehicle damage susceptibility, density, and collapse physics. */
export type StructuralMaterial =
  | 'glass'
  | 'drywall'
  | 'timber'
  | 'masonry'
  | 'concrete'
  | 'heavy_steel'
  | 'reinforced_concrete';

/** Vehicle ramming weight class: light (Quad/Moto/Jackal), medium (Bastion/APC), heavy (Aegis MBT/Frame). */
export type VehicleRamClass = 'light' | 'medium' | 'heavy';

/** Outcome of a moving vehicle attempting to smash through a world collider. */
export interface VehicleRamResult {
  readonly hit: boolean;
  readonly breached: boolean;
  readonly speedRetain: number;
  readonly material?: StructuralMaterial;
}

/** Structural cluster contract exposed via WorldObjects.destruction. Full runtime type lives in src/world/destruction.ts. */
export interface StructuralClusterLike {
  readonly id: string;
  readonly tag?: string;
  readonly kind: string;
  readonly label: string;
  readonly value: number;
  readonly spawnPoint?: THREE.Vector3;
  readonly collapsed: boolean;
  readonly destroyedFraction: number;
  readonly center: THREE.Vector3;
  /** A live structural target, if the simulation exposes individual supports. */
  demolitionPoint?(from: THREE.Vector3): { readonly basePos: THREE.Vector3; readonly state: string } | undefined;
}

export type FirePhase = 'unlit' | 'preheat' | 'igniting' | 'raging' | 'ember' | 'ash';

/** `thermite` is the one ground fire water does not put out. `carpet` burns where it is lit and hardly creeps. */
export type FuelKind = 'grass' | 'wood' | 'oil' | 'napalm' | 'fabric' | 'concrete' | 'thermite' | 'carpet';

export interface FireWindSpec {
  /** Normalized horizontal wind vector X. */
  readonly dirX: number;
  /** Normalized horizontal wind vector Z. */
  readonly dirZ: number;
  /** Base wind speed in m/s (0 indoors, 6..12 outdoors). */
  readonly speed: number;
  /** Periodic gust amplitude in m/s. */
  readonly gust: number;
  /** 0 = damp/muddy, 1 = normal, 1.5 = bone-dry tinderbox. */
  readonly dryness: number;
  /** Base surface puddle wetness 0..1 fed to CPU puddle sampling (default 0.35). */
  readonly wetness?: number;
}

export interface WorldFireSystem {
  /** Injects thermal heat (and optional ignition energy) into the fire field. */
  addHeat(pos: THREE.Vector3, radius: number, energy: number, source?: string): void;
  /** Spills liquid accelerant (napalm / barrel oil) that burns hot even on concrete/metal. */
  spillFuel(pos: THREE.Vector3, normal: THREE.Vector3, radius: number, fuel: 'napalm' | 'oil' | 'thermite', amount?: number): void;
  /** Snuffs active fire cells, cools props/structures, and suppresses reignition in radius. */
  extinguishRadius(pos: THREE.Vector3, radius: number): void;
  /** High-explosive blast shockwave: snuffs weak flame cells at the core and flings embers outward. */
  blastDisrupt(pos: THREE.Vector3, radius: number, incendiary?: boolean): void;
  /** Continuous normalized fire heat at a world point (0 = cold, 1 = raging inferno). */
  heatAt(pos: THREE.Vector3): number;
  /** Current wind vector including gusts, written into `out`. */
  windAt(out: THREE.Vector3): THREE.Vector3;
  /** Number of currently active burning cells (diagnostic / tests). */
  readonly activeCount: number;
}

/** A strike can synchronize the travelling rupture with its visible pressure front. */
export interface NukeSweepOptions {
  readonly speed: number;
  readonly liftWreckage: boolean;
}

/** Physics-enabled structural destruction engine interface exposed on WorldObjects. */
export interface DestructionManagerLike {
  addCluster(spec: unknown): StructuralClusterLike;
  isClusterAlive(tag: string): boolean;
  getCluster(tag: string): StructuralClusterLike | undefined;
  aliveClusters(kind?: string): StructuralClusterLike[];
  nukeSweep(epicenter: THREE.Vector3, maxRadius?: number, options?: NukeSweepOptions): void;
  blast(center: THREE.Vector3, radius: number, amount: number, source: string): void;
  damageCollider(collider: RAPIER.Collider | null, amount: number, source: string, hitPoint?: THREE.Vector3): boolean;
  /** True when `collider` belongs to an intact destructible glass node. */
  isGlass?(collider: RAPIER.Collider | null): boolean;
  /** Shatters intact destructible glass nodes within `radius` of `center`. */
  shatterGlassInRadius?(center: THREE.Vector3, radius: number, source: string): number;
  addThermalHeat?(center: THREE.Vector3, radius: number, energy: number, source?: string): void;
  extinguishRadius?(center: THREE.Vector3, radius: number): void;
  tryVehicleRam?(
    collider: RAPIER.Collider | null,
    ramClass: VehicleRamClass,
    speed: number,
    hitPoint: THREE.Vector3,
    forwardDir: THREE.Vector3,
  ): VehicleRamResult;
  clear(): void;
  reset(): void;
}

/**
 * Jump pads, launch ramps, hazards and the player are handled by the world itself. Enemies and the combat system
 * use this interface: they poll hazards and pads, and they report damage to explosives. Explosives never apply
 * damage on their own; they raise 'world:explosion' and the combat system resolves it.
 */
/**
 * A table men can throw over for cover (world/flipTables.ts). It stands as ordinary furniture until somebody does; on its side its
 * top is a wall about waist high between `shelter` and whatever `facing` points at.
 */
export interface FlipTable {
  readonly id: number;
  /** The middle of it, on the floor, and the yaw its long side runs across (local x is the long side). */
  readonly position: THREE.Vector3;
  readonly yaw: number;
  readonly width: number;
  readonly depth: number;
  readonly state: 'standing' | 'falling' | 'down' | 'broken';
  /** Once `falling` or `down`: the flat direction its top faces, away from the men behind it. */
  readonly facing: THREE.Vector3;
  /** Once `falling` or `down`: the floor points a man crouches at behind it, one or two of them. */
  readonly shelter: readonly THREE.Vector3[];
}

/** Every table on the map that can go over. Absent on a map that has none. */
export interface FlipTables {
  readonly list: readonly FlipTable[];
  /** The floor point a man stands at to throw it over against a threat at `threat`, or false: gone, over already, or no room. */
  grip(table: FlipTable, threat: THREE.Vector3, out: THREE.Vector3): boolean;
  /** Over it goes, away from a man standing at `from`. False when it cannot. Emits `table:flipped`, and `table:broken` when it is shot to bits. */
  flip(table: FlipTable, from: THREE.Vector3): boolean;
}

/** A door with leaves that swing, are kicked in and shot through (world/map/office/doors.ts), as far as anybody else needs to know it. */
export interface SwingDoor {
  readonly center: THREE.Vector3;
  /** Across the opening, flat. */
  readonly normal: THREE.Vector3;
  readonly floor: number;
  /** 0 shut, 1 or -1 open that way, 2 swinging loose. */
  readonly target: number;
  readonly make: string;
  /** What is left of each leaf, and how far it stands open in radians. */
  readonly leaves: readonly { readonly count: number; readonly whole: boolean; readonly angle: number }[];
}
export interface SwingDoors {
  readonly doors: readonly SwingDoor[];
  /** Somebody puts his shoulder to it. Host. */
  force(door: SwingDoor, from: THREE.Vector3): void;
  /** Somebody pulls it to behind him. One that swings loose does not shut. Host. */
  shut(door: SwingDoor): void;
}

export interface WorldObjects {
  /** The doors of a map whose doors open (the Office). */
  readonly doors?: SwingDoors;
  /** Tables men can throw over (world/flipTables.ts), on a map that has them. */
  readonly tables?: FlipTables;
  /** A solid world collider that can move or disappear during play. */
  unstableSupport?(collider: RAPIER.Collider): boolean;
  /** A nuke goes through this to reach the ground: anything that moves, breaks or comes down, and rubble. */
  comesApart?(collider: RAPIER.Collider): boolean;
  /** A blast of this source can break it, or it is loose already: a falling bomb goes through it (weapons/bore.ts). */
  givesWayTo?(collider: RAPIER.Collider, source: string): boolean;
  /** That bomb's hole in it, `width` metres from its middle. `amount` is what it does to a thing that has no storeys. */
  bore?(collider: RAPIER.Collider, at: THREE.Vector3, width: number, amount: number, source: string): void;
  /** Local cosmetic response only. Never applies damage or moves gameplay colliders. */
  scatterLoose?(at: THREE.Vector3, radius: number, speed: number): void;
  /** Facing that chips off walls, columns and ceilings: world/facing.ts. `bare` is true where it is already gone. */
  readonly facing?: { hit(point: THREE.Vector3, amount: number): number; bare(point: THREE.Vector3): unknown };
  /** A round flew from `from` to `to`: the tree crowns on its way lose leaves (world/trees.ts). They have no collider. */
  rustle?(from: THREE.Vector3, to: THREE.Vector3, damage: number, source: string): void;
  /** What a round meets there, when the map or the furniture knows better than the collider: stone, carpet, a monitor, a sofa. */
  finishAt?(collider: RAPIER.Collider | null, at: THREE.Vector3, normal: THREE.Vector3): ImpactSurface | null;
  /** A fast player physically met a light prop. True only after its solid collider is gone. */
  bumpProp?(collider: RAPIER.Collider | null, velocity: THREE.Vector3, rush: boolean): boolean;
  /** A round someone else fired, replayed here, met this collider: if it is a car it is marked, and nothing more. */
  markCar?(collider: RAPIER.Collider | null, at: THREE.Vector3): void;
  /** What a round does to the facing of a wall, written down and shown before or after (the bullet camera). */
  noteWear?(wear: import('../world/objects').ShotWear | null): void;
  showWear?(wear: import('../world/objects').ShotWear, whole: boolean, pieces?: boolean): void;
  /** Moving timber makes its own splinters and dust instead of fixed marks and sparks. */
  isWoodenDoor?(collider: RAPIER.Collider | null): boolean;
  /** Timber panels, shacks and stalls share collision surfaces with dirt and masonry. */
  isWoodenStructure?(collider: RAPIER.Collider | null): boolean;
  /** The fountain (map/office/fountain.ts): the player stands in it, and how wet they still are. */
  readonly water?: { readonly washing: boolean; readonly wetness: number };
  /** Every place that is wet now, sprinklers to extinguisher clouds, and whether the player is under one (world/water.ts). */
  readonly wet?: import('../world/water').WaterField;
  /** Optional lethal fall plane Y; below this elevation players and falling enemies die immediately. */
  readonly killY?: number | null;
  /** True when `collider` belongs to an explosive barrel or tank. */
  isExplosive(collider: RAPIER.Collider | null): boolean;
  /** True when `collider` belongs to an intact breakable glass pane or destructible glass node (not static decorative glass). */
  isBreakableGlass?(collider: RAPIER.Collider | null): boolean;
  /** Instantly shatters a breakable glass collider (and optionally adjacent glass panes within `adjacentRadius`). */
  shatterGlass?(collider: RAPIER.Collider | null, hitPoint?: THREE.Vector3, source?: string, adjacentRadius?: number): boolean;
  /** Damages the explosive owning `collider`. Returns true if the collider was an explosive. `wallSource` is what counts against structure. */
  damageExplosive(collider: RAPIER.Collider | null, amount: number, source: string, hitPoint?: THREE.Vector3, wallSource?: string): boolean;
  /** Damages every explosive in range, with distance falloff. Rockets and grenades call this so barrels chain. */
  /** `cause`: what went off, where `source` names whoever set it off or the blast is only its pressure wave. */
  damageExplosivesInRadius(center: THREE.Vector3, radius: number, amount: number, source: string, cause?: string): void;
  /** The map's building stands on a frame, so its floors and walls can go. */
  readonly framed?: boolean;
  /** An aircraft's hull strikes the map's framed building. False on a map without one, where it does nothing. */
  crash?(hit: import('./gameplay').CrashHit, source: string): boolean;
  /** A blast on the framed building alone: a shell that must not set off the map's barrels. Does nothing on other maps. */
  blastFrame?(center: THREE.Vector3, radius: number, source: string): void;
  /** A piece that came off an aircraft in the air lands: glass and props there break, on a map with a framed building. */
  clatter?(center: THREE.Vector3): void;
  /** Attempts to smash a moving vehicle through a destructible structure/wall collider. */
  tryVehicleRam?(
    collider: RAPIER.Collider | null,
    ramClass: VehicleRamClass,
    speed: number,
    hitPoint: THREE.Vector3,
    forwardDir: THREE.Vector3,
  ): VehicleRamResult;
  /** Hazard at a position, or null. Enemies poll this and apply dps themselves. */
  hazardAt(position: THREE.Vector3): HazardState | null;
  /** If `position` is on a jump pad, writes its launch velocity to `out` and returns true. */
  padAt(position: THREE.Vector3, out: THREE.Vector3): boolean;
  /** If `position` stands on a moving platform, writes its velocity to `out` and returns true. The player adds this while grounded. */
  platformVelocity(position: THREE.Vector3, out: THREE.Vector3): boolean;
  /** Reactor mood: stable cyan, unstable flicker, critical warm. For bosses and the last stand. */
  setReactorState(state: ReactorState): void;
  /** Walls, gates, shacks, stalls and pillars, in the order the map placed them. Blasts wear them through `damageExplosivesInRadius`. */
  readonly structures?: readonly Structure[];
  /** Physics-enabled multi-node structural destruction manager. */
  readonly destruction?: DestructionManagerLike;
  /** Systemic wind/slope-driven world fire simulation. */
  readonly fire?: WorldFireSystem;
  /** Expanding nuke shockwave that shatters structural clusters and structures sequentially by distance. */
  nukeSweep?(center: THREE.Vector3, maxRadius?: number, options?: NukeSweepOptions): void;
  /** Optional runtime hook invoked when a shot/hit strikes a non-explosive collider. Return true if handled. */
  colliderHitHandler?: ((collider: RAPIER.Collider, amount: number, source: string) => boolean) | null;
  /** Optional runtime hook invoked when a radial blast occurs. */
  blastHandler?: ((center: THREE.Vector3, radius: number, amount: number, source: string) => void) | null;
}

// ---------------------------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------------------------

export type GameState = 'boot' | 'menu' | 'playing' | 'paused' | 'gameover';

export interface GameEvents {
  'game:state': { from: GameState; to: GameState };
  'player:damaged': { amount: number; from?: THREE.Vector3; type: string };
  'player:healed': { amount: number };
  'player:died': { source: string };
  /** `wall` marks a wall kick, `bounce` a slam bounce, `enemy` a spring off a kicked body, `spring` a springboard off an enemy's head, `ledge` a leap off a ledge hang, `pipe` a kick-off from a pipe/column. */
  'player:jumped': { double: boolean; wall?: boolean; slide?: boolean; bounce?: boolean; enemy?: boolean; spring?: boolean; ledge?: 'up' | 'side' | 'out'; pipe?: boolean; perch?: boolean };
  /** `roll`: it is rolled out of, so the thud and the stumble are the roll's. */
  'player:landed': { impact: number; slam?: boolean; roll?: boolean };
  'player:dashed': { dir: THREE.Vector3 };
  'player:slide': { active: boolean };
  /** A planted boot or the leading edge of a slide. Load follows the print, 0 (dry) to 1. */
  'player:wetStep': { load: number; left: boolean; sliding: boolean; inPool: boolean };
  'player:wallrun': { active: boolean };
  /** `impact` is the height fallen in meters. `radius` is the shockwave reach in meters. `big`: a big slam (`MOVE.bigSlamHeight`). */
  'player:slam': { impact: number; position: THREE.Vector3; radius: number; big?: boolean };
  'player:slamstart': { position: THREE.Vector3 };
  /** A kick batted a live enemy grenade away (weapons/melee/Kick.ts): the men saw their own grenade come back. */
  'player:punt': { position: THREE.Vector3 };
  /**
   * An air assassination landed (parkour phase 2): `blade` a plunge with a melee weapon, `slam` a grab-and-slam with a gun.
   * `fall` is metres dived, `targetUid` the man it finished (a boss takes a heavy hit instead).
   */
  'player:dropkill': { kind: 'blade' | 'slam'; position: THREE.Vector3; fall: number; targetUid: number };
  /** `height` is the climb in meters. */
  'player:mantle': { height: number };
  'player:vault': { height: number; seconds: number };
  /** Over the shoulder out of a landing: how hard it was, and the speed it comes up at. */
  'player:roll': { impact: number; speed: number; seconds: number };
  /** Up onto, or off, the top of a post. */
  'player:perch': { active: boolean };
  /** Swinging out round something overhead: how far, and whether it is by the hands off a wall or a twist in the air. */
  'player:lip': { out: number; wall: boolean };
  /** A wall run carried on round an outside corner, the wall on that side of the view. */
  'player:wallcorner': { side: number };
  'world:hazard': { kind: string; position: THREE.Vector3 };
  /** Something that sheltered a man there (a desk top, a cabinet, a divider) has just gone. */
  'world:coverGone': { position: THREE.Vector3 };
  /** A table went over (`state` is 'falling'), and later a table on its side was shot to bits. Shared object: read it now. */
  'table:flipped': { table: FlipTable };
  'table:broken': { table: FlipTable };
  /** A window pane or structural glass panel actually shattered. */
  'world:glassBreak': { position: THREE.Vector3 };
  /** An explosive went off. The combat system applies `damage` with falloff over `radius` to enemies and the player. */
  'world:explosion': { position: THREE.Vector3; radius: number; damage: number; kind: 'barrel' | 'tank'; source: string; chained?: boolean };
  'world:pad': { position: THREE.Vector3; velocity: THREE.Vector3 };
  /** A structure or structural cluster collapsed and was liquidated for asset value. */
  'world:liquidated': { label: string; value: number; position: THREE.Vector3; kind: string };
  /** A spent casing hit the floor. `strength` is 0..1, loudest on the first bounce. The payload object is reused. */
  'fx:casing': { position: THREE.Vector3; kind: 'pistol' | 'rifle' | 'shotgun' | 'cannon' | 'petal' | 'necked'; strength: number };
}

// ---------------------------------------------------------------------------------------------
// Root context
// ---------------------------------------------------------------------------------------------

/**
 * Everything a system can reach. Fields are filled in during boot, so systems must read them in
 * `init` or later, never in a constructor. Gameplay systems added later extend this interface.
 */
export interface Ctx {
  time: GameTime;
  events: EventBus<GameEvents>;
  input: InputSystem;
  render: RenderSystem;
  physics: PhysicsSystem;
  world: WorldSystem;
  characters: CharacterLibrary;
  gore: GoreSystem;
  fx: FxSystem;
  audio: AudioSystem;
  player: PlayerSystem;
  camera: CameraRig;
  /** Published by Game when constructed; lets systems defer non-critical warmups until boot exits. */
  bulletCam?: import('../player/bulletDirector').BulletDirector;
  game?: { readonly state: GameState };
}

declare module './gameplay' {
  interface ProjectileSpec {
    /** Heavy bomber CBU-105 aerial cluster canister (28 m airburst into 52-submunition carpet). */
    aerialCluster?: boolean;
    /** BLU-121/B thermobaric fuel-air warhead (juiced-up howitzer blast, Tier-3 destruction, massive knockback). */
    thermobaric?: boolean;
  }
}
