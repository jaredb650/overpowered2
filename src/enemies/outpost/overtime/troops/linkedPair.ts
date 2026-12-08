/**
 * Stage 3D: Linked Pair (`TROOPS.linkedPair` in plan.ts).
 *
 * Two matching troopers joined on one nerve link:
 *  - Silhouette: brushed-steel mastoid plates behind the ears with an occipital bus, and a thin glowing light strip
 *    running down both sides and the nape of the neck into the collar yoke — pulsing in exact phase sync between the pair,
 *    turning frantic crimson when the partner dies, and going dark on death.
 *  - Shared nerve stagger: a hit on one staggers the linked partner within 0.2 s (`staggerWithin`).
 *  - Partner death -> Berserk then collapse: the survivor becomes fearless (immune to break/surrender) and 40% faster
 *    (`berserkSpeed: 1.4`) for 10 s (`berserkSeconds: 10`), then collapses and dies automatically.
 *  - Clean Disconnect: killing both within 3 s (`cleanWithin: 3`) awards the `CLEAN DISCONNECT` bonus and emits
 *    `overtime:disconnect` with `clean: true`.
 *  - Split-sentence callouts: while both live, lines alternate across >= 3 segments (`splitTurnsMin: 3`, A -> B -> A);
 *    when one dies, the survivor finishes the line alone, slowly.
 *  - Chatter facts & events: holds `twinsUp` while a pair is alive, emits `overtime:troop` and `overtime:disconnect`.
 */
import * as THREE from 'three';
import { swapEnemyArchetype } from '../models';
import { HumanoidBone as B } from '../../../../characters/rig';
import type { CharacterInstance, Ctx, DamageInfo } from '../../../../core/contracts';
import type { EnemyInstance } from '../../../../core/gameplay';
import { clamp } from '../../../../core/math';
import type { Enemy } from '../../../Enemy';
import type { EnemyManager } from '../../../EnemyManager';
import { airtime } from '../../chatter/rules';
import { VOICE_INDEX } from '../../chatter/voices';
import type { CommsLine } from '../../events';
import { soldierOf, type Soldier } from '../../soldier';
import { TROOPS } from '../plan';
import { registerTroop } from '../troops';
import { dressSpecialist, setSpecialistGlow, type SpecialistKit } from '../../../../characters/elite/specialistKit';
import { isEliteId } from '../../elite/plan';
import { SPECIAL } from '../../elite/specialistPlan';

const NUMBERS = TROOPS.linkedPair.numbers;

/** Seconds from a hit on one twin to the sympathetic nerve stagger on the partner (strictly <= 0.2 s `staggerWithin`). */
export const LINKED_STAGGER_DELAY = 0.06;
/** Duration of the sympathetic stagger on the partner, seconds. */
export const LINKED_STAGGER_DURATION = 0.55;
/** Minimum gap between sympathetic staggers on the same twin so rapid SMG rounds do not stun-lock endlessly. */
const STAGGER_COOLDOWN = 0.22;
/** Score awarded on a Clean Disconnect (both killed within 3 s). */
export const CLEAN_DISCONNECT_SCORE = 500;
export const CLEAN_DISCONNECT_LABEL = TROOPS.linkedPair.bonus?.name ?? 'CLEAN DISCONNECT';
export const CLEAN_DISCONNECT_COLOR = '#39e0ff';
/** Damage source tag for the 10 s post-berserk automatic collapse. */
export const LINKED_COLLAPSE_SOURCE = 'linkedPairCollapse';

/** Normal linked pulse frequency (Hz) and frantic berserk strobe frequency (Hz). */
export const LINKED_PULSE_HZ = 1.25;
export const BERSERK_PULSE_HZ = 5.6;
/** Seconds between automatic split-sentence combat callouts for a live pair. */
const CALLOUT_GAP_MIN = 8.5;
const CALLOUT_GAP_MAX = 13.5;
/** Delay before the survivor starts finishing the sentence slowly after partner death. */
const SOLO_FINISH_DELAY = 0.55;
/** Extra pause between solo-finish words/clauses so the survivor sounds noticeably slower. */
const SOLO_SEGMENT_GAP = 0.9;

export type LinkVisualMode = 'linked' | 'berserk' | 'dead';

export interface SplitCallout {
  readonly id: string;
  readonly segments: readonly string[];
  readonly soloFinish: string;
}

/**
 * Built-in split-sentence callouts (mirrored in `tools/voice/ot-3d-linked-lines.json` for Stage 3W).
 * Every entry has >= 3 alternating segments (A -> B -> A [-> B]) and a slow solo-finish variant.
 */
export const LINKED_SPLIT_CALLOUTS: readonly SplitCallout[] = [
  {
    id: 'ot.linked.split.1',
    segments: ["He's in the", 'yard, by the', 'gate.'],
    soloFinish: '...yard... by the... gate.',
  },
  {
    id: 'ot.linked.split.2',
    segments: ['Left side,', 'past the low', 'wall, moving', 'fast.'],
    soloFinish: '...past the wall... still... moving.',
  },
  {
    id: 'ot.linked.split.3',
    segments: ['Reloading —', 'cover the', 'doorway now.'],
    soloFinish: '...cover the... doorway... nobody there.',
  },
  {
    id: 'ot.linked.split.4',
    segments: ['Sightline is', 'clear, taking', 'the shot.'],
    soloFinish: '...clear... taking... it myself.',
  },
  {
    id: 'ot.linked.split.5',
    segments: ['He flanked', 'under the', 'catwalk, eyes', 'low.'],
    soloFinish: '...under the... catwalk... eyes... low.',
  },
  {
    id: 'ot.linked.split.6',
    segments: ['Hold your', 'corner — he', 'baited the', 'corner.'],
    soloFinish: '...hold your... corner... still... holding.',
  },
  {
    id: 'ot.linked.split.7',
    segments: ['Keep step,', 'two metres', 'off the pillar.'],
    soloFinish: '...two metres... off the... pillar.',
  },
  {
    id: 'ot.linked.split.8',
    segments: ['Crossfire', 'is open on', 'the stair.'],
    soloFinish: '...open... on the... stair.',
  },
  {
    id: 'ot.linked.split.9',
    segments: ['Push left,', 'pin him by', 'the crates.'],
    soloFinish: '...pin him... by the... crates.',
  },
  {
    id: 'ot.linked.split.10',
    segments: ['I hear him', 'behind the', 'concrete, flush', 'him out.'],
    soloFinish: '...behind the... concrete... flush... him.',
  },
  {
    id: 'ot.linked.split.11',
    segments: ['Stay on', 'my pulse —', 'break right', 'on three.'],
    soloFinish: '...stay on... my... pulse...',
  },
  {
    id: 'ot.linked.split.12',
    segments: ['No cover', 'left here,', 'move up together.'],
    soloFinish: '...move up... alone.',
  },
];

// ---------------------------------------------------------------------------------------------------------------------------
// Visual rig: brushed-steel ear plates + occipital bus + synchronized thin glowing neck/collar light strip
// ---------------------------------------------------------------------------------------------------------------------------

export interface LinkedGearRig {
  /** Set for the Elite twins: their own kit's glow stands in for the strips. */
  kit?: SpecialistKit;
  stripMat: THREE.MeshStandardMaterial;
  haloMat: THREE.MeshBasicMaterial;
  mode: LinkVisualMode;
  intensity: number;
  phase: number;
}

const STEEL_COLOR = 0xd0dce6;
const DARK_STEEL_COLOR = 0x262e36;
const LINKED_CYAN = new THREE.Color(0x3beeff);
const SHOCK_WHITE = new THREE.Color(0xdcfaff);
const BERSERK_RED = new THREE.Color(0xff2016);
const DEAD_GLASS = new THREE.Color(0x11161b);
const _tmpColor = new THREE.Color();

let sharedSteelMat: THREE.MeshStandardMaterial | null = null;
let sharedDarkSteelMat: THREE.MeshStandardMaterial | null = null;

function steelMat(): THREE.MeshStandardMaterial {
  if (!sharedSteelMat) {
    sharedSteelMat = new THREE.MeshStandardMaterial({
      color: STEEL_COLOR,
      metalness: 0.72,
      roughness: 0.24,
    });
  }
  return sharedSteelMat;
}

function darkSteelMat(): THREE.MeshStandardMaterial {
  if (!sharedDarkSteelMat) {
    sharedDarkSteelMat = new THREE.MeshStandardMaterial({
      color: DARK_STEEL_COLOR,
      metalness: 0.72,
      roughness: 0.45,
    });
  }
  return sharedDarkSteelMat;
}

function box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function cyl(rt: number, rb: number, h: number, seg: number, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/**
 * Attaches the Linked Pair hardware onto a Trooper's head, neck, and upper chest collar with `untilReset = true`
 * so `Character.reset()` cleanly strips all props on pool reuse.
 */
export function attachLinkedGear(char: CharacterInstance): LinkedGearRig {
  const steel = steelMat();
  const dark = darkSteelMat();

  const stripMat = new THREE.MeshStandardMaterial({
    color: LINKED_CYAN.clone(),
    emissive: LINKED_CYAN.clone(),
    emissiveIntensity: 3.0,
    roughness: 0.18,
    metalness: 0.1,
    toneMapped: false,
  });

  const haloMat = new THREE.MeshBasicMaterial({
    color: LINKED_CYAN.clone(),
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    toneMapped: false,
  });

  // Baked SDF Linked Pair (`ot_linked`): bone-white & obsidian armor, dual-bar cyan visor, twin stub antennae,
  // 360-deg neural collar, and 5-vertebra dorsal spine are sculpted in. Mount only flush pulsing state emitters
  // so `applyLinkedRigVisual` smoothly shifts cyan <-> berserk crimson strobe <-> dead dark!
  if (char.archetype === 'ot_linked') {
    const s = 1.02;
    const headRig = new THREE.Group();
    headRig.name = 'linkedPair_headTips';
    for (const side of [-1, 1] as const) {
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 10, 8), stripMat);
      tip.position.set(side * 0.158 * s, 0.345 * s, -0.095 * s);
      headRig.add(tip);
      const halo = new THREE.Mesh(new THREE.SphereGeometry(0.0155, 10, 8), haloMat);
      halo.position.copy(tip.position);
      headRig.add(halo);
    }
    const neckRig = new THREE.Group();
    neckRig.name = 'linkedPair_collarRing';
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.136 * s, 0.0085, 8, 28), stripMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.014 * s, -0.006 * s);
    neckRig.add(ring);
    const ringHalo = new THREE.Mesh(new THREE.TorusGeometry(0.139 * s, 0.016, 8, 28), haloMat);
    ringHalo.rotation.x = Math.PI / 2;
    ringHalo.position.copy(ring.position);
    neckRig.add(ringHalo);

    const chestRig = new THREE.Group();
    chestRig.name = 'linkedPair_spineNodes';
    for (const side of [-1, 1] as const) {
      const bar = cyl(0.0085, 0.0085, 0.115 * s, 8, stripMat, side * 0.088 * s, (1.385 - 1.25) * s, -0.200 * s);
      chestRig.add(bar);
      const bHalo = cyl(0.016, 0.016, 0.125 * s, 8, haloMat, side * 0.088 * s, (1.385 - 1.25) * s, -0.202 * s);
      chestRig.add(bHalo);
    }
    char.attachProp(B.head, headRig, true);
    char.attachProp(B.neck, neckRig, true);
    char.attachProp(B.chest, chestRig, true);
    return { stripMat, haloMat, mode: 'linked', intensity: 3.0, phase: 0 };
  }

  // 1. Head bone: brushed-steel mastoid plates behind both ears + occipital bridge + sync aerial stub.
  // Positioned right behind the ears & beneath/along the helmet rim so they read cleanly from side, 3/4, back, and front.
  const headRig = new THREE.Group();
  headRig.name = 'linkedPair_headGear';

  for (const side of [-1, 1] as const) {
    const ear = new THREE.Group();
    ear.position.set(side * 0.120, 0.048, -0.042);
    ear.rotation.set(0.05, side * -0.22, side * -0.06);

    // Dark recessed gasket sitting flush against the mastoid
    ear.add(box(0.014, 0.098, 0.076, dark, -side * 0.005, 0, 0));
    // Primary brushed-steel plate behind the ear
    ear.add(box(0.026, 0.088, 0.066, steel, side * 0.007, 0, 0));
    // Machined upper & lower bevel flanges catching directional light
    ear.add(box(0.022, 0.018, 0.058, steel, side * 0.013, 0.032, -0.002));
    ear.add(box(0.022, 0.016, 0.058, steel, side * 0.013, -0.032, -0.002));
    // Corner rivets
    ear.add(cyl(0.0045, 0.0045, 0.008, 6, dark, side * 0.021, 0.028, 0.021, 0, 0, Math.PI / 2));
    ear.add(cyl(0.0045, 0.0045, 0.008, 6, dark, side * 0.021, -0.028, 0.021, 0, 0, Math.PI / 2));
    ear.add(cyl(0.0045, 0.0045, 0.008, 6, dark, side * 0.021, -0.028, -0.021, 0, 0, Math.PI / 2));
    // Thin glowing recessed neural slit along the rear-outer face of the steel plate
    ear.add(box(0.010, 0.066, 0.013, stripMat, side * 0.018, -0.004, -0.016));
    ear.add(box(0.018, 0.076, 0.024, haloMat, side * 0.019, -0.004, -0.016));
    // Lower conduit elbow feeding outside the scarf straight into the neck light strip
    ear.add(box(0.018, 0.044, 0.022, steel, side * 0.002, -0.058, -0.014, 0.14, 0, side * 0.12));
    ear.add(box(0.010, 0.042, 0.012, stripMat, side * 0.012, -0.058, -0.014, 0.14, 0, side * 0.12));

    // Subtle cranial sync aerial pin on the left (+X) ear plate for crisp silhouette readability
    if (side === 1) {
      ear.add(cyl(0.0045, 0.0065, 0.072, 6, steel, 0.015, 0.066, -0.018, -0.15, 0, -0.08));
      ear.add(cyl(0.007, 0.007, 0.018, 8, stripMat, 0.018, 0.104, -0.024, -0.15, 0, -0.08));
    }

    headRig.add(ear);
  }

  // Occipital steel bridge tying left and right ear plates across the base of the skull
  headRig.add(box(0.194, 0.036, 0.026, dark, 0, 0.028, -0.110));
  headRig.add(box(0.174, 0.024, 0.020, steel, 0, 0.030, -0.118));
  headRig.add(box(0.136, 0.011, 0.012, stripMat, 0, 0.028, -0.125));
  headRig.add(box(0.148, 0.022, 0.020, haloMat, 0, 0.028, -0.125));

  // 2. Neck bone: armored steel conduit rails with thin glowing light strips running down both sides + rear nape,
  // routed cleanly outside the trooper's cloth scarf so the continuous strip from ear plate to collar never clips.
  const neckRig = new THREE.Group();
  neckRig.name = 'linkedPair_neckStrip';

  for (const side of [-1, 1] as const) {
    // Side neck steel rail + thin glowing filament clearing the scarf cleanly
    neckRig.add(box(0.020, 0.132, 0.028, dark, side * 0.092, 0.038, -0.016, 0.08, 0, side * -0.16));
    neckRig.add(box(0.012, 0.126, 0.014, stripMat, side * 0.102, 0.038, -0.014, 0.08, 0, side * -0.16));
    neckRig.add(box(0.022, 0.136, 0.026, haloMat, side * 0.104, 0.038, -0.014, 0.08, 0, side * -0.16));
  }
  // Rear nape neural spine strip (unmistakable from behind and 3/4 back)
  neckRig.add(box(0.036, 0.130, 0.024, dark, 0, 0.040, -0.084, -0.10, 0, 0));
  neckRig.add(box(0.018, 0.124, 0.014, stripMat, 0, 0.040, -0.093, -0.10, 0, 0));
  neckRig.add(box(0.032, 0.134, 0.026, haloMat, 0, 0.040, -0.093, -0.10, 0, 0));
  // Thin glowing collar-ring tie around the base of the neck (reads cleanly from front even at 25 m)
  neckRig.add(box(0.156, 0.024, 0.018, dark, 0, 0.004, 0.078));
  neckRig.add(box(0.142, 0.012, 0.012, stripMat, 0, 0.004, 0.086));
  neckRig.add(box(0.154, 0.024, 0.022, haloMat, 0, 0.004, 0.086));

  // 3. Chest bone: machined steel collar yoke continuing the neck strip into clavicle/sternum & dorsal spine bars.
  // Ensures 25 m readability from front, side, back, and above in Kill House yard light.
  const chestRig = new THREE.Group();
  chestRig.name = 'linkedPair_collarYoke';

  for (const side of [-1, 1] as const) {
    // Steel clavicle bracket hugging the collar shoulder line
    chestRig.add(box(0.038, 0.026, 0.180, steel, side * 0.102, 0.270, 0.002, 0.08, 0, side * -0.18));
    // Thin front chest collar strip continuing down from the side of the neck
    chestRig.add(box(0.024, 0.106, 0.022, dark, side * 0.080, 0.214, 0.118, -0.16, side * 0.24, side * 0.14));
    chestRig.add(box(0.013, 0.098, 0.014, stripMat, side * 0.083, 0.214, 0.127, -0.16, side * 0.24, side * 0.14));
    chestRig.add(box(0.024, 0.108, 0.024, haloMat, side * 0.084, 0.214, 0.128, -0.16, side * 0.24, side * 0.14));
  }
  // Upper dorsal spine link bar on the back between the shoulder blades
  chestRig.add(box(0.044, 0.168, 0.024, dark, 0, 0.188, -0.128, 0.06, 0, 0));
  chestRig.add(box(0.058, 0.034, 0.026, steel, 0, 0.260, -0.130));
  chestRig.add(box(0.018, 0.148, 0.014, stripMat, 0, 0.182, -0.138, 0.06, 0, 0));
  chestRig.add(box(0.034, 0.158, 0.026, haloMat, 0, 0.182, -0.138, 0.06, 0, 0));

  char.attachProp(B.head, headRig, true);
  char.attachProp(B.neck, neckRig, true);
  char.attachProp(B.chest, chestRig, true);

  return { stripMat, haloMat, mode: 'linked', intensity: 3.0, phase: 0 };
}

export function applyLinkedRigVisual(rig: LinkedGearRig, mode: LinkVisualMode, phase: number, shockFlash = 0): void {
  applyRigVisual(rig, mode, phase, shockFlash);
}

/** The Elite Neural Twins' lit spines (characters/elite/specialistKit.ts), driven as the Garrison pair's strips are. */
export function attachTwinGear(char: CharacterInstance, ctx: Ctx | null): LinkedGearRig {
  const kit = dressSpecialist(ctx, char, 'twin');
  return { stripMat: UNUSED_STRIP, haloMat: UNUSED_HALO, mode: 'linked', intensity: 1, phase: 0, kit };
}

const UNUSED_STRIP = new THREE.MeshStandardMaterial();
const UNUSED_HALO = new THREE.MeshBasicMaterial();

/** Their red beat: a slow double pulse together, a hammering strobe alone, out when he is dead. */
function applyTwinVisual(rig: LinkedGearRig, mode: LinkVisualMode, phase: number, shockFlash: number): void {
  let level = 0;
  if (mode === 'berserk') level = 1.4 + (0.5 + 0.5 * Math.sin(phase * Math.PI * 2)) * 2.4;
  else if (mode === 'linked') {
    const p = phase - Math.floor(phase);
    const beat = Math.exp(-(((p - 0.18) / 0.09) ** 2)) + 0.72 * Math.exp(-(((p - 0.38) / 0.11) ** 2));
    level = 0.45 + clamp(beat, 0, 1) * 1.5 + clamp(shockFlash, 0, 1) * 2;
  }
  rig.intensity = level;
  setSpecialistGlow(rig.kit!, level);
}

function applyRigVisual(rig: LinkedGearRig, mode: LinkVisualMode, phase: number, shockFlash: number): void {
  rig.mode = mode;
  rig.phase = phase;
  if (rig.kit) {
    applyTwinVisual(rig, mode, phase, shockFlash);
    return;
  }
  if (mode === 'dead') {
    rig.intensity = 0;
    rig.stripMat.color.copy(DEAD_GLASS);
    rig.stripMat.emissive.copy(DEAD_GLASS);
    rig.stripMat.emissiveIntensity = 0;
    rig.haloMat.opacity = 0;
    return;
  }
  if (mode === 'berserk') {
    // Frantic high-frequency crimson strobe
    const s = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2);
    const wave = s * s;
    const intensity = 1.9 + wave * 3.9;
    rig.intensity = intensity;
    _tmpColor.copy(BERSERK_RED).lerp(SHOCK_WHITE, wave * 0.28);
    rig.stripMat.color.copy(_tmpColor);
    rig.stripMat.emissive.copy(BERSERK_RED);
    rig.stripMat.emissiveIntensity = intensity;
    rig.haloMat.color.copy(BERSERK_RED);
    rig.haloMat.opacity = 0.28 + wave * 0.34;
    return;
  }
  // Synchronized double-beat heartbeat pulse (exact same phase on both twins)
  const p = phase - Math.floor(phase);
  const beat1 = Math.exp(-Math.pow((p - 0.18) / 0.09, 2));
  const beat2 = 0.72 * Math.exp(-Math.pow((p - 0.38) / 0.11, 2));
  const pulse = clamp(beat1 + beat2, 0, 1);
  const shock = clamp(shockFlash, 0, 1);
  const intensity = 1.55 + pulse * 2.85 + shock * 2.6;
  rig.intensity = intensity;
  _tmpColor.copy(LINKED_CYAN).lerp(SHOCK_WHITE, clamp(pulse * 0.35 + shock * 0.75, 0, 1));
  rig.stripMat.color.copy(_tmpColor);
  rig.stripMat.emissive.copy(_tmpColor);
  rig.stripMat.emissiveIntensity = intensity;
  rig.haloMat.color.copy(_tmpColor);
  rig.haloMat.opacity = 0.24 + pulse * 0.28 + shock * 0.3;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Linked Pair runtime controller
// ---------------------------------------------------------------------------------------------------------------------------

interface PendingStagger {
  at: number;
  dir: THREE.Vector3;
}

interface ActiveSentence {
  callout: SplitCallout;
  /** Index of the next segment to speak (0..segments.length - 1). */
  cursor: number;
  /** Which member speaks `cursor = 0` (`0` = a, `1` = b). Alternates each turn while both live. */
  lead: 0 | 1;
  nextAt: number;
  solo: boolean;
  /** Remaining segments queued for slow solo finish after partner death. */
  soloParts: string[];
  soloCursor: number;
}

/** What the faction does with a pair of Elite twins (specialists.ts): their talk, and the survivor's frenzy. */
export interface TwinHooks {
  together(a: Soldier, b: Soldier): void;
  frenzy(survivor: Soldier): void;
  spent(survivor: Soldier): void;
}
let twinHooks: TwinHooks | null = null;
export function setTwinHooks(hooks: TwinHooks | null): void {
  twinHooks = hooks;
}

export interface LinkedMember {
  readonly enemy: Enemy;
  readonly uid: number;
  readonly slot: 0 | 1;
  readonly soldier: Soldier | null;
  readonly rig: LinkedGearRig;
  alive: boolean;
  captured: boolean;
  diedAt: number;
  berserk: boolean;
  berserkLeft: number;
  speedBoostApplied: boolean;
  berserkTargetSpeed: number;
  lastStaggerAt: number;
  pendingStagger: PendingStagger | null;
  talkingUntil: number;
  talkingFrom: number;
  talkingText: string;
}

export interface LinkedPair {
  readonly id: number;
  readonly squadKey: object | null;
  a: LinkedMember;
  b: LinkedMember | null;
  pulsePhase: number;
  shockFlash: number;
  firstDeathAt: number;
  cleanAwarded: boolean;
  disconnectSent: boolean;
  calloutAt: number;
  sentence: ActiveSentence | null;
  /** Elite Neural Twins: a harder frenzy, their own side's words. */
  elite: boolean;
}

export interface LinkedPairHost {
  stagger(e: Enemy, seconds: number, dir?: THREE.Vector3, strength?: number): void;
  applyDamage(e: Enemy, damage: DamageInfo): unknown;
  readonly model?: {
    kill(e: Enemy, damage: DamageInfo, region: 'head' | 'chest', res: null): void;
  };
}

export interface LinkedPulseSnapshot {
  readonly pairId: number;
  readonly mode: LinkVisualMode;
  readonly phase: number;
  readonly intensity: number;
}

const _hitDir = new THREE.Vector3();
const _collapseDir = new THREE.Vector3(0, -1, 0);
const _up = new THREE.Vector3(0, 1, 0);

/** Active runtime system for the `registerTroop` bridge. Set by `EnemyManager` (or tests). */
let activeSystem: LinkedPairSystem | null = null;

export function setActiveLinkedPairSystem(sys: LinkedPairSystem | null): void {
  activeSystem = sys;
}

export function getActiveLinkedPairSystem(): LinkedPairSystem | null {
  return activeSystem;
}

export class LinkedPairSystem {
  private readonly pairs: LinkedPair[] = [];
  private readonly byUid = new Map<number, { pair: LinkedPair; member: LinkedMember }>();
  private readonly offs: (() => void)[] = [];
  private readonly deck: SplitCallout[] = [];
  private readonly line: CommsLine = {
    kind: 'order',
    text: '',
    squad: 'Linked Pair',
    speaker: 'Link-1',
    enemy: null,
    position: new THREE.Vector3(),
    row: -1,
    name: -1,
    dead: -1,
    slots: null,
    why: '',
    voice: VOICE_INDEX.t2,
    clip: null,
    radio: false,
    ally: false,
  };
  private nextPairId = 1;
  private now = 0;
  private twinsFactOn = false;

  constructor(
    private readonly ctx: Ctx,
    private readonly host: LinkedPairHost,
    private readonly roll: () => number = Math.random,
  ) {
    this.offs.push(
      ctx.events.on('enemy:hit', ev => this.onHit(ev.enemy, ev.damage, ev.result.killed)),
      ctx.events.on('enemy:killed', ev => this.onKilled(ev.enemy, ev.damage)),
    );
  }

  dispose(): void {
    for (const off of this.offs.splice(0)) off();
    if (activeSystem === this) activeSystem = null;
  }

  reset(): void {
    this.pairs.length = 0;
    this.byUid.clear();
    this.deck.length = 0;
    this.nextPairId = 1;
    this.now = 0;
    this.syncTwinsFact();
  }

  /** Called by `TroopLedger.claim('linkedPair', s, s.squad)` for each man of the pair in Overtime. */
  enlistSoldier(s: Soldier): LinkedPair {
    // Look for an open 1-man pair waiting in the same squad.
    const open = this.pairs.find(p => p.squadKey === s.squad && p.b === null && this.isMemberValid(p.a));
    if (open) {
      const b = this.makeMember(s.e, s, 1);
      open.b = b;
      this.byUid.set(b.uid, { pair: open, member: b });
      if (open.a.soldier) {
        open.a.soldier.buddy = s;
        s.buddy = open.a.soldier;
      }
      applyRigVisual(b.rig, open.a.alive ? 'linked' : 'berserk', open.pulsePhase, open.shockFlash);
      this.ctx.events.emit('overtime:troop', { troop: 'linkedPair', id: b.uid, state: 'arrived' });
      // If partner A already died before B finished arriving, B goes straight to berserk.
      if (!open.a.alive && !b.berserk) this.enterBerserk(open, b);
      this.syncTwinsFact();
      return open;
    }

    const a = this.makeMember(s.e, s, 0);
    const pair: LinkedPair = {
      id: this.nextPairId++,
      squadKey: s.squad,
      a,
      b: null,
      pulsePhase: 0,
      shockFlash: 0,
      firstDeathAt: -Infinity,
      cleanAwarded: false,
      disconnectSent: false,
      calloutAt: this.now + 2.5 + this.roll() * 3.0,
      sentence: null,
      elite: !!s.elite,
    };
    this.pairs.push(pair);
    this.byUid.set(a.uid, { pair, member: a });
    applyRigVisual(a.rig, 'linked', pair.pulsePhase, 0);
    this.ctx.events.emit('overtime:troop', { troop: 'linkedPair', id: a.uid, state: 'arrived' });
    this.syncTwinsFact();
    return pair;
  }

  /** Co-op host snapshot of tracked Linked Pair members (alive or recently dead), their pair id, visual mode, and shock state. */
  snapshot(): { uid: number; pairId: number; mode: LinkVisualMode; shock: boolean }[] {
    const out: { uid: number; pairId: number; mode: LinkVisualMode; shock: boolean }[] = [];
    for (let i = 0; i < this.pairs.length; i++) {
      const p = this.pairs[i]!;
      for (const m of [p.a, p.b]) {
        if (!m || m.enemy.uid !== m.uid) continue;
        const alive = this.isMemberAlive(m);
        const mode: LinkVisualMode = !alive ? 'dead' : m.berserk ? 'berserk' : 'linked';
        out.push({ uid: m.uid, pairId: p.id, mode, shock: alive && p.shockFlash > 0.25 });
      }
    }
    return out;
  }

  /**
   * Explicitly links two spawned `Enemy` instances as a Linked Pair (used by the Test Range Lab button and tests).
   * Works whether or not Outpost is active.
   */
  linkEnemies(enemyA: Enemy, enemyB: Enemy): LinkedPair {
    const solA = soldierOf(enemyA) ?? null;
    const solB = soldierOf(enemyB) ?? null;
    const a = this.makeMember(enemyA, solA, 0);
    const b = this.makeMember(enemyB, solB, 1);
    if (solA && solB) {
      solA.buddy = solB;
      solB.buddy = solA;
    }
    const pair: LinkedPair = {
      id: this.nextPairId++,
      squadKey: solA?.squad ?? null,
      a,
      b,
      pulsePhase: 0,
      shockFlash: 0,
      firstDeathAt: -Infinity,
      cleanAwarded: false,
      disconnectSent: false,
      calloutAt: this.now + 2.0 + this.roll() * 2.5,
      sentence: null,
      elite: isEliteId(enemyA.id),
    };
    this.pairs.push(pair);
    this.byUid.set(a.uid, { pair, member: a });
    this.byUid.set(b.uid, { pair, member: b });
    applyRigVisual(a.rig, 'linked', pair.pulsePhase, 0);
    applyRigVisual(b.rig, 'linked', pair.pulsePhase, 0);
    this.ctx.events.emit('overtime:troop', { troop: 'linkedPair', id: a.uid, state: 'arrived' });
    this.ctx.events.emit('overtime:troop', { troop: 'linkedPair', id: b.uid, state: 'arrived' });
    this.syncTwinsFact();
    return pair;
  }

  /** Read-only view of active pairs (for tests & diagnostics). */
  get activePairs(): readonly LinkedPair[] {
    return this.pairs;
  }

  /** Finds the pair a live or recently tracked enemy belongs to (checking `uid` to prevent pooled reuse leaks). */
  pairOf(e: EnemyInstance): LinkedPair | null {
    const hit = this.byUid.get(e.uid);
    if (!hit || hit.member.enemy !== e || hit.member.enemy.uid !== hit.member.uid) return null;
    return hit.pair;
  }

  /** Current visual pulse telemetry for an enemy (useful for synchronization tests & visual checks). */
  pulseOf(e: EnemyInstance): LinkedPulseSnapshot | null {
    const hit = this.byUid.get(e.uid);
    if (!hit || hit.member.enemy !== e || hit.member.enemy.uid !== hit.member.uid) return null;
    return {
      pairId: hit.pair.id,
      mode: hit.member.rig.mode,
      phase: hit.member.rig.phase,
      intensity: hit.member.rig.intensity,
    };
  }

  /** Immediately starts a split-sentence callout on a pair (useful for testing & Lab inspection). */
  triggerCallout(pair?: LinkedPair, callout?: SplitCallout): boolean {
    const target = pair ?? this.pairs.find(p => this.bothAlive(p));
    if (!target || !this.bothAlive(target)) return false;
    this.startSplitSentence(target, callout);
    return true;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.now += dt;

    for (let i = this.pairs.length - 1; i >= 0; i--) {
      const pair = this.pairs[i]!;
      this.reconcilePoolState(pair);

      const aLive = this.isMemberAlive(pair.a);
      const bLive = pair.b !== null && this.isMemberAlive(pair.b);

      // Update shared pulse phase & shock decay
      const anyBerserk = (aLive && pair.a.berserk) || (bLive && pair.b !== null && pair.b.berserk);
      const hz = anyBerserk ? BERSERK_PULSE_HZ : LINKED_PULSE_HZ;
      pair.pulsePhase = (pair.pulsePhase + dt * hz) % 1000;
      if (pair.shockFlash > 0) pair.shockFlash = Math.max(0, pair.shockFlash - dt * 5.5);

      // Update each member (stagger queue, berserk timer & fearless hold, capture state, visuals)
      this.updateMember(pair, pair.a, dt);
      if (pair.b) this.updateMember(pair, pair.b, dt);

      // Split-sentence dialogue scheduler
      this.updateDialogue(pair);

      // Prune fully dead/recycled pairs once no active dialogue or pending events remain
      const stillAlive = this.isMemberAlive(pair.a) || (pair.b !== null && this.isMemberAlive(pair.b));
      if (!stillAlive && !pair.sentence) {
        this.byUid.delete(pair.a.uid);
        if (pair.b) this.byUid.delete(pair.b.uid);
        this.pairs.splice(i, 1);
      }
    }

    this.syncTwinsFact();
  }

  // -------------------------------------------------------------------------------------------
  // Internal helpers
  // -------------------------------------------------------------------------------------------

  private makeMember(enemy: Enemy, soldier: Soldier | null, slot: 0 | 1): LinkedMember {
    const elite = isEliteId(enemy.id);
    if (!elite) swapEnemyArchetype(enemy, this.ctx, 'ot_linked', { clearPlates: true });
    const rig = elite ? attachTwinGear(enemy.char, this.ctx) : attachLinkedGear(enemy.char);
    return {
      enemy,
      uid: enemy.uid,
      slot,
      soldier,
      rig,
      alive: enemy.alive,
      captured: false,
      diedAt: -Infinity,
      berserk: false,
      berserkLeft: 0,
      speedBoostApplied: false,
      berserkTargetSpeed: enemy.speedMul * (elite ? SPECIAL.twins.berserkSpeed : NUMBERS.berserkSpeed),
      lastStaggerAt: -Infinity,
      pendingStagger: null,
      talkingUntil: -Infinity,
      talkingFrom: -Infinity,
      talkingText: '',
    };
  }

  private isMemberValid(m: LinkedMember): boolean {
    return m.enemy.uid === m.uid;
  }

  private isMemberAlive(m: LinkedMember): boolean {
    return m.alive && m.enemy.alive && m.enemy.uid === m.uid;
  }

  private bothAlive(p: LinkedPair): boolean {
    return p.b !== null && this.isMemberAlive(p.a) && this.isMemberAlive(p.b);
  }

  private partnerOf(p: LinkedPair, m: LinkedMember): LinkedMember | null {
    return m === p.a ? p.b : p.a;
  }

  /** Guards against pooled reuse or silent withdrawals (`manager.withdraw`) that did not emit `enemy:killed`. */
  private reconcilePoolState(pair: LinkedPair): void {
    for (const m of [pair.a, pair.b]) {
      if (!m || !m.alive) continue;
      if (m.enemy.uid !== m.uid || !m.enemy.alive) {
        m.alive = false;
        m.pendingStagger = null;
        applyRigVisual(m.rig, 'dead', pair.pulsePhase, 0);
      }
    }
  }

  private updateMember(pair: LinkedPair, m: LinkedMember, dt: number): void {
    if (!this.isMemberAlive(m)) {
      if (m.rig.mode !== 'dead') applyRigVisual(m.rig, 'dead', pair.pulsePhase, 0);
      return;
    }

    // Track prisoner/capture state (`overtime:troop` captured)
    if (!m.captured && !m.berserk && m.soldier && m.soldier.fate === 'surrender') {
      m.captured = true;
      this.ctx.events.emit('overtime:troop', { troop: 'linkedPair', id: m.uid, state: 'captured' });
    }

    // Fire queued sympathetic nerve stagger within 0.2 s (`staggerWithin`)
    if (m.pendingStagger && this.now >= m.pendingStagger.at) {
      const pend = m.pendingStagger;
      m.pendingStagger = null;
      this.applySympatheticStagger(pair, m, pend.dir);
    }

    // Berserk state: fearless + 1.4x speed for 10 s, then automatic collapse
    if (m.berserk) {
      this.holdFearlessAndSpeed(m);
      m.berserkLeft -= dt;
      if (m.berserkLeft <= 0) {
        m.berserkLeft = 0;
        if (pair.elite && m.soldier) twinHooks?.spent(m.soldier);
        this.collapseSurvivor(m);
        return;
      }
    }

    const mode: LinkVisualMode = m.berserk ? 'berserk' : 'linked';
    applyRigVisual(m.rig, mode, pair.pulsePhase, pair.shockFlash);
  }

  private onHit(enemy: EnemyInstance, damage: DamageInfo, killed: boolean): void {
    if (damage.amount <= 0) return;
    const hit = this.byUid.get(enemy.uid);
    if (!hit || hit.member.enemy !== enemy || !this.isMemberValid(hit.member)) return;
    const { pair, member } = hit;

    // Cut active speech on the struck twin if they were talking
    this.cutMemberSpeech(member);

    if (killed) return;

    const partner = this.partnerOf(pair, member);
    if (!partner || !this.isMemberAlive(partner)) return;
    if (this.now - partner.lastStaggerAt < STAGGER_COOLDOWN && partner.pendingStagger === null) return;

    // Queue shared nerve stagger within 0.2 s (`staggerWithin: 0.2`)
    const dir = _hitDir.copy(damage.dir);
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, 1);
    else dir.normalize();
    if (!partner.pendingStagger) {
      partner.pendingStagger = { at: this.now + LINKED_STAGGER_DELAY, dir: dir.clone() };
    } else {
      partner.pendingStagger.dir.copy(dir);
    }
    pair.shockFlash = 1;
  }

  private applySympatheticStagger(pair: LinkedPair, partner: LinkedMember, dir: THREE.Vector3): void {
    if (!this.isMemberAlive(partner)) return;
    partner.lastStaggerAt = this.now;
    pair.shockFlash = 1;
    this.host.stagger(partner.enemy, LINKED_STAGGER_DURATION, dir, 0.65);
    // Guarantee stagger timer is set even on dummy/stubbed enemies where DamageModel.stagger might early-out
    partner.enemy.stagger = Math.max(partner.enemy.stagger, LINKED_STAGGER_DURATION);
    this.ctx.fx?.sparks?.(partner.enemy.center, _up, 6, 0x5ef0ff);
  }

  private onKilled(enemy: EnemyInstance, damage: DamageInfo): void {
    const hit = this.byUid.get(enemy.uid);
    if (!hit || hit.member.enemy !== enemy || !hit.member.alive) return;
    const { pair, member } = hit;

    this.cutMemberSpeech(member);
    member.alive = false;
    member.diedAt = this.now;
    member.pendingStagger = null;
    member.berserk = false;
    applyRigVisual(member.rig, 'dead', pair.pulsePhase, 0);

    this.ctx.events.emit('overtime:troop', { troop: 'linkedPair', id: member.uid, state: 'dead' });

    const partner = this.partnerOf(pair, member);
    const partnerAlive = partner !== null && this.isMemberAlive(partner);

    if (partnerAlive && partner) {
      // First twin died while partner still lives -> partner goes berserk (10 s, fearless, 1.4x speed)
      if (!Number.isFinite(pair.firstDeathAt)) pair.firstDeathAt = this.now;
      this.enterBerserk(pair, partner);
      if (!pair.disconnectSent) {
        pair.disconnectSent = true;
        this.ctx.events.emit('overtime:disconnect', { id: member.uid, clean: false });
      }
      this.transitionToSoloFinish(pair, partner);
    } else if (partner && !partnerAlive) {
      // Second twin died -> check Clean Disconnect (<= 3 s from first death, not via auto-collapse)
      const elapsed = this.now - pair.firstDeathAt;
      const isCollapse = damage.source === LINKED_COLLAPSE_SOURCE;
      if (!pair.cleanAwarded && !isCollapse && Number.isFinite(pair.firstDeathAt) && elapsed <= NUMBERS.cleanWithin + 1e-6) {
        pair.cleanAwarded = true;
        this.awardCleanDisconnect(member);
      }
      pair.sentence = null;
    }

    this.syncTwinsFact();
  }

  private enterBerserk(pair: LinkedPair, survivor: LinkedMember): void {
    if (survivor.berserk) return;
    survivor.berserk = true;
    survivor.berserkLeft = pair.elite ? SPECIAL.twins.berserkSeconds : NUMBERS.berserkSeconds;
    survivor.captured = false;
    if (!survivor.speedBoostApplied) {
      const faster = pair.elite ? SPECIAL.twins.berserkSpeed : NUMBERS.berserkSpeed;
      survivor.speedBoostApplied = true;
      survivor.berserkTargetSpeed = survivor.enemy.speedMul * faster;
      survivor.enemy.speedMul = survivor.berserkTargetSpeed;
      if (survivor.soldier) {
        survivor.soldier.baseSpeed *= faster;
      }
    }
    this.holdFearlessAndSpeed(survivor);
    applyRigVisual(survivor.rig, 'berserk', pair.pulsePhase, 1);
    this.ctx.fx?.sparks?.(survivor.enemy.center, _up, 12, 0xff3b2a);
    if (pair.elite && survivor.soldier) twinHooks?.frenzy(survivor.soldier);
  }

  private holdFearlessAndSpeed(m: LinkedMember): void {
    const s = m.soldier;
    if (s) {
      s.holdout = true;
      s.morale = s.baseMorale;
      s.state = 'steady';
      if (s.fate !== 'none') s.fate = 'none';
      s.urgency = 2;
      if (s.sprintLeft < 1) s.sprintLeft = Math.max(1, m.berserkLeft);
    } else if (m.enemy.speedMul < m.berserkTargetSpeed) {
      m.enemy.speedMul = m.berserkTargetSpeed;
    }
  }

  private collapseSurvivor(m: LinkedMember): void {
    const e = m.enemy;
    if (!e.alive || e.uid !== m.uid) return;
    const dmg: DamageInfo = {
      amount: e.health + 500,
      type: 'true',
      point: e.center.clone(),
      dir: _collapseDir.clone(),
      force: 0,
      gib: false,
      source: LINKED_COLLAPSE_SOURCE,
      region: 'head',
    };
    if (this.host.model) {
      this.host.model.kill(e, dmg, 'head', null);
    } else {
      this.host.applyDamage(e, dmg);
    }
    // Defensive cleanup if a test stubbed applyDamage without emitting enemy:killed
    if (m.alive && !e.alive) {
      m.alive = false;
      m.berserk = false;
      applyRigVisual(m.rig, 'dead', 0, 0);
      this.ctx.events.emit('overtime:troop', { troop: 'linkedPair', id: m.uid, state: 'dead' });
      this.syncTwinsFact();
    }
  }

  private awardCleanDisconnect(second: LinkedMember): void {
    const pos = second.enemy.center;
    this.ctx.events.emit('overtime:disconnect', { id: second.uid, clean: true });
    this.ctx.progression?.award?.(CLEAN_DISCONNECT_SCORE, CLEAN_DISCONNECT_LABEL, pos);
    this.ctx.hud?.feed?.(`${CLEAN_DISCONNECT_LABEL} +${CLEAN_DISCONNECT_SCORE}`, CLEAN_DISCONNECT_COLOR);
    this.ctx.hud?.floatText?.(pos, `${CLEAN_DISCONNECT_LABEL} +${CLEAN_DISCONNECT_SCORE}`, CLEAN_DISCONNECT_COLOR);
    this.ctx.audio?.play?.('style_bonus');
  }

  // -------------------------------------------------------------------------------------------
  // Split-sentence dialogue (>= 3 alternating turns while both live; slow solo finish on death)
  // -------------------------------------------------------------------------------------------

  private updateDialogue(pair: LinkedPair): void {
    // The Elite twins speak in their own side's recorded words, not the Garrison pair's split sentences.
    if (pair.elite) {
      if (!this.bothAlive(pair) || this.now < pair.calloutAt) return;
      pair.calloutAt = this.now + CALLOUT_GAP_MIN + this.roll() * (CALLOUT_GAP_MAX - CALLOUT_GAP_MIN);
      const a = pair.a.soldier, b = pair.b!.soldier;
      if (a && b) twinHooks?.together(a, b);
      return;
    }
    const sent = pair.sentence;
    if (sent) {
      if (this.now < sent.nextAt) return;
      if (sent.solo) {
        const survivor = this.isMemberAlive(pair.a) ? pair.a : (pair.b && this.isMemberAlive(pair.b) ? pair.b : null);
        if (!survivor || sent.soloCursor >= sent.soloParts.length) {
          pair.sentence = null;
          return;
        }
        const text = sent.soloParts[sent.soloCursor++]!;
        this.emitMemberLine(pair, survivor, text, `${sent.callout.id}.solo.${sent.soloCursor}`, 'linkedPair:soloFinish');
        if (sent.soloCursor >= sent.soloParts.length) {
          pair.sentence = null;
        } else {
          sent.nextAt = this.now + airtime(text) * 0.75 + SOLO_SEGMENT_GAP;
        }
        return;
      }

      // Both-alive split-sentence handoff (A -> B -> A ...)
      if (!this.bothAlive(pair)) {
        const survivor = this.isMemberAlive(pair.a) ? pair.a : (pair.b && this.isMemberAlive(pair.b) ? pair.b : null);
        if (survivor) this.transitionToSoloFinish(pair, survivor);
        else pair.sentence = null;
        return;
      }
      if (sent.cursor >= sent.callout.segments.length) {
        pair.sentence = null;
        pair.calloutAt = this.now + CALLOUT_GAP_MIN + this.roll() * (CALLOUT_GAP_MAX - CALLOUT_GAP_MIN);
        return;
      }
      const speakerSlot = ((sent.lead + sent.cursor) % 2) as 0 | 1;
      const speaker = speakerSlot === 0 ? pair.a : pair.b!;
      const text = sent.callout.segments[sent.cursor]!;
      const turn = sent.cursor++;
      this.emitMemberLine(pair, speaker, text, `${sent.callout.id}.${turn}`, 'linkedPair:split');
      if (sent.cursor >= sent.callout.segments.length) {
        pair.sentence = null;
        pair.calloutAt = this.now + CALLOUT_GAP_MIN + this.roll() * (CALLOUT_GAP_MAX - CALLOUT_GAP_MIN);
      } else {
        // Tight handoff so the sentence flows across both speakers seamlessly
        sent.nextAt = this.now + clamp(airtime(text) * 0.48, 0.25, 0.85);
      }
      return;
    }

    // Periodically start a split-sentence callout while both twins live and are active (not lab dummies)
    if (this.bothAlive(pair) && !pair.a.enemy.dummy && !pair.b!.enemy.dummy && this.now >= pair.calloutAt) {
      this.startSplitSentence(pair);
    }
  }

  private startSplitSentence(pair: LinkedPair, explicit?: SplitCallout): void {
    const callout = explicit ?? this.dealCallout();
    const lead: 0 | 1 = this.roll() < 0.5 ? 0 : 1;
    pair.sentence = {
      callout,
      cursor: 0,
      lead,
      nextAt: this.now,
      solo: false,
      soloParts: [],
      soloCursor: 0,
    };
    // Emit turn 0 immediately so callers/tests observe the start of the sentence right away
    this.updateDialogue(pair);
  }

  private transitionToSoloFinish(pair: LinkedPair, survivor: LinkedMember): void {
    if (pair.elite) return;
    const active = pair.sentence;
    if (active && !active.solo && active.cursor < active.callout.segments.length) {
      // Survivor slowly finishes the remaining unspoken segments of the interrupted sentence
      const remaining = active.callout.segments.slice(active.cursor);
      const slowParts = remaining.map(seg => `...${seg.replace(/^[,\s—-]+/, '')}`);
      active.solo = true;
      active.soloParts = slowParts.length > 0 ? slowParts : [active.callout.soloFinish];
      active.soloCursor = 0;
      active.nextAt = this.now + SOLO_FINISH_DELAY;
      return;
    }
    // Even if not mid-sentence at the exact death frame, the survivor slowly finishes a broken thought alone
    const callout = active?.callout ?? this.dealCallout();
    pair.sentence = {
      callout,
      cursor: callout.segments.length,
      lead: survivor.slot,
      nextAt: this.now + SOLO_FINISH_DELAY,
      solo: true,
      soloParts: [callout.soloFinish],
      soloCursor: 0,
    };
  }

  private dealCallout(): SplitCallout {
    if (this.deck.length === 0) this.deck.push(...LINKED_SPLIT_CALLOUTS);
    const i = Math.min(this.deck.length - 1, Math.floor(this.roll() * this.deck.length));
    return this.deck.splice(i, 1)[0]!;
  }

  private emitMemberLine(pair: LinkedPair, m: LinkedMember, text: string, clip: string, why: string): void {
    const line = this.line;
    const squadName = m.soldier?.squad?.name ?? `Link-${pair.id}`;
    const label = m.soldier ? `${squadName}-${m.soldier.seat + 1}` : `Link-${pair.id}${m.slot === 0 ? 'A' : 'B'}`;
    line.text = text;
    line.clip = clip;
    line.squad = squadName;
    line.speaker = label;
    line.enemy = m.enemy;
    line.position.copy(m.enemy.position);
    line.voice = m.soldier && m.soldier.voice >= 0 ? m.soldier.voice : (m.slot === 0 ? VOICE_INDEX.t2 : VOICE_INDEX.t3);
    line.why = why;
    line.radio = false;
    line.row = -1;
    const dur = airtime(text);
    m.talkingFrom = this.now;
    m.talkingUntil = this.now + dur;
    m.talkingText = text;
    this.ctx.events.emit('comms:line', line);
  }

  private cutMemberSpeech(m: LinkedMember): void {
    if (this.now >= m.talkingUntil || !m.talkingText) return;
    const span = Math.max(0.05, m.talkingUntil - m.talkingFrom);
    const at = Math.max(1, Math.min(m.talkingText.length - 1, Math.round(((this.now - m.talkingFrom) / span) * m.talkingText.length)));
    m.talkingUntil = -Infinity;
    this.ctx.events.emit('comms:cut', {
      enemy: m.enemy,
      speaker: m.soldier ? `${m.soldier.squad.name}-${m.soldier.seat + 1}` : `Link-${m.slot === 0 ? 'A' : 'B'}`,
      at,
      radio: false,
    });
  }

  private syncTwinsFact(): void {
    let anyLive = false;
    for (const p of this.pairs) {
      if (this.isMemberAlive(p.a) || (p.b !== null && this.isMemberAlive(p.b))) {
        anyLive = true;
        break;
      }
    }
    if (anyLive !== this.twinsFactOn) {
      this.twinsFactOn = anyLive;
      this.ctx.events.emit('overtime:fact', { fact: 'twinsUp', on: anyLive });
    }
  }
}

/** Registers the Linked Pair troop builder with `TroopLedger` (`overtime/troops.ts`). */
export function registerLinkedPairTroop(): void {
  registerTroop({
    id: 'linkedPair',
    enlist(s: Soldier): void {
      activeSystem?.enlistSoldier(s);
    },
  });
}

// Register at module import so Overtime rounds 16+ seat Linked Pairs automatically.
registerLinkedPairTroop();
