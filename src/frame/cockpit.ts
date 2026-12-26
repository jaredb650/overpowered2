/**
 * The Distraint Frame's procedural 3D chassis, first-person cockpit, and modular part mount points — Bureau
 * heavy-industrial silhouette built from bevelled 2D profiles (`prism`) in obsidian, gunmetal, steel, brass, crimson
 * optics, and amber standby lamps.
 *
 *   The cockpit   near-view roll-cage, brow, sill, and angled side consoles round the eye, with open chin glass so
 *                 looking down shows the ground at the feet for stomps, plus 3 progressive canopy crack overlays.
 *   The arms      world-space `Gun`s (see `src/frame/models/` and `arms.ts`), visible in the bottom corners from inside
 *                 and articulated from outside.
 *   The body      hunched bevelled torso, overhanging visor brow, layered shoulder pauldrons, up to 3 modular shoulder
 *                 mounts (`FRAME_PLACES.shoulders`), dorsal reactor cooling slats, twin thruster bells with live jet
 *                 cones, pelvis turntable, and reverse-jointed 3-toed legs (or custom leg/cockpit/engine visuals).
 *
 * Every place is in torso space: x right, y up from the hips, -z ahead. `FRAME_PLACES` keeps eye, arms, shoulders and
 * jets aligned between single-player (`Frame`) and co-op (`FramePuppet`).
 */
import * as THREE from 'three';
import { clamp, smoothstep, wrapAngle } from '../core/math';
import { ModelBuilder, type ModelMaterials } from '../progression/modelkit';
import { FRAME } from './data';
import { crouch, DISPLAY_SECONDS, EQUIPMENT_SECONDS, shieldLift, shudder, STAND_SECONDS, WAKE_SECONDS } from './ignition';
import { calmStartup, Windshield } from './windshield';
import { FrameMotion } from './motion';
import type { StrikePose } from './strike';
import {
  frameStats, headOf, paintOf, shouldersOf, type DriveKind, type FrameLoadout, type FramePartId, type GaitKind, type HeadKind, type ShoulderKind,
} from './loadout';
import {
  ACROSS, AMBER, BUREAU_PALETTE, DARK, GUNMETAL, IRON, OBSIDIAN, RED, STEEL,
  frameBuilder, paletteKey, prism, resolvePalette,
  type ChassisPlaces, type CockpitVisual, type EngineVisual, type FramePalette, type HeadVisual, type LegsVisual,
} from './models/shared';
import { frameMaterials, rolledSteel } from './models/finish';
import { SHOULDER_MODELS } from './models/shoulders';
import { buildStruts } from './models/struts';
import { RearHatch, fitBulkhead } from './models/hatch';
import { CabinOptics } from './models/cabin';
import { bureauHull } from './models/chassis/foundry';
import { buildChassisVisual } from './models/chassis';
import { buildHeadVisual } from './models/heads';
import { buildSprinterLegs } from './models/legs-sprinter';
import { buildHeavyLegs } from './models/legs-heavy';
import { buildTreadsLegs } from './models/legs-treads';
import { buildSpiderLegs } from './models/legs-spider';
import { buildHoverLegs } from './models/legs-hover';
import { buildWheelLegs } from './models/legs-wheels';
import { buildAeroQuadLegs } from './models/legs-aeroquad';
import { buildEngineVisual } from './models/engine-kit';
import type { ExpansionVisualState } from './expansions/types';
import { ExpansionVisuals } from './expansions/visuals';

export { ROTARY_ARM } from './models/rotary';
export { CANNON_ARM } from './models/cannon40';
export { HOWITZER_ARM } from './models/howitzer105';

/** Hips over the feet, and the torso's places from there. */
export const FRAME_PLACES = {
  hips: 3.9,
  /** The eye: `FRAME.eye` over the feet, `FRAME.podAhead` ahead of the hips. */
  eye: [0, FRAME.eye - 3.9, -FRAME.podAhead] as const,
  /** Where the head / sensor crown mounts on the standard torso. */
  head: [0, 2.25, -0.79] as const,
  /** Where each arm's gun turns. */
  rotary: [-1.75, 0.15, -1.15] as const,
  cannon: [1.75, 0.15, -1.15] as const,
  /** The middle of the six tubes on the right shoulder (also `shoulders[0]`). */
  pod: [1.55, 2.35, 0.2] as const,
  /** Up to 3 shoulder mount points on the torso: slot 0 = right shoulder, slot 1 = left shoulder, slot 2 = dorsal top. */
  shoulders: [
    [1.55, 2.35, 0.2] as const,
    [-1.55, 2.35, 0.2] as const,
    [0, 2.65, 0.35] as const,
  ] as const,
  /** Where the jets burn, on the back. */
  jets: [0, 1.0, 1.9] as const,
} as const;

const DEFAULT_JET_NOZZLES: readonly (readonly [number, number, number])[] = [
  [-1.2, 0.5, 1.98],
  [1.2, 0.5, 1.98],
];

export const STANDARD_CHASSIS_PLACES: ChassisPlaces = {
  eye: FRAME_PLACES.eye,
  head: FRAME_PLACES.head,
  leftArm: FRAME_PLACES.rotary,
  rightArm: FRAME_PLACES.cannon,
  shoulders: FRAME_PLACES.shoulders,
  jets: FRAME_PLACES.jets,
  jetNozzles: DEFAULT_JET_NOZZLES,
};

/**
 * First-person cockpit roll-cage around the eye (origin = eye). Wide unobstructed center field of view, bevelled angled
 * A-pillars at the screen margins, overhead sensor brow, slim sill with open chin glass (so looking down shows the feet
 * for stomps), and dual angled side consoles with glowing telemetry bars.
 */
function cockpit(b: ModelBuilder): void {
  for (const s of [1, -1]) {
    // Raked chamfered A-pillar framing the viewport edges.
    b.solid(prism([[-0.06, -0.62], [0.06, -0.58], [0.04, 0.68], [-0.07, 0.64]], 0.075, 0.015), OBSIDIAN, { at: [s * 1.07, 0.04, -0.74], rot: [0.12, 0, s * 0.11] });
    // Inner gasket trim + grab handle along each pillar.
    b.box(0.02, 1.12, 0.03, GUNMETAL, { at: [s * 1.03, 0.04, -0.7], rot: [0.12, 0, s * 0.11] });
    b.cyl(0.014, 0.014, 0.28, 8, STEEL, { at: [s * 0.99, 0.14, -0.64], rot: [0.12, 0, s * 0.11] });
    // Side bulkhead wall behind the pillar.
    b.box(0.08, 1.25, 1.35, GUNMETAL, { at: [s * 1.18, 0, 0.04] });
    b.box(0.03, 0.85, 0.9, IRON, { at: [s * 1.13, -0.05, -0.05] });
    // Angled side instrument console with bevelled hood.
    b.solid(prism([[-0.32, -0.16], [0.34, -0.16], [0.28, 0.16], [-0.26, 0.2]], 0.56, 0.025), OBSIDIAN, { at: [s * 0.9, -0.78, -0.44], rot: [0.36, s * -0.14, 0] });
    b.box(0.46, 0.03, 0.34, GUNMETAL, { at: [s * 0.88, -0.63, -0.48], rot: [0.36, s * -0.14, 0] });
    // Crisp glowing console indicator pips & bar graph.
    for (let i = 0; i < 4; i++) {
      b.glow(new THREE.BoxGeometry(0.048, 0.016, 0.018), i === 1 ? RED : AMBER, 3.2, { at: [s * (0.72 + i * 0.085), -0.61, -0.61 + i * 0.02] });
    }
    b.glow(new THREE.BoxGeometry(0.18, 0.012, 0.014), RED, 2.5, { at: [s * 0.84, -0.65, -0.56] });
  }
  // Overhead armoured brow bar, central optics sensor pod, and roof deck.
  b.solid(prism([[-0.1, -0.04], [0.1, -0.04], [0.06, 0.05], [-0.08, 0.05]], 2.24, 0.015), OBSIDIAN, { at: [0, 0.742, -0.8], rot: ACROSS });
  b.box(0.36, 0.05, 0.12, GUNMETAL, { at: [0, 0.725, -0.79] });
  b.glow(new THREE.BoxGeometry(0.08, 0.014, 0.014), RED, 3.4, { at: [0, 0.705, -0.74] });
  b.glow(new THREE.BoxGeometry(0.03, 0.012, 0.012), AMBER, 2.8, { at: [-0.12, 0.705, -0.74] });
  b.glow(new THREE.BoxGeometry(0.03, 0.012, 0.012), AMBER, 2.8, { at: [0.12, 0.705, -0.74] });
  b.box(2.3, 0.06, 1.25, DARK, { at: [0, 0.835, -0.22] });
  // Slim lower instrument sill and two armoured chin-glass frame rails (center open for stomp sightlines).
  b.solid(prism([[-0.08, -0.035], [0.08, -0.035], [0.05, 0.035], [-0.07, 0.035]], 2.18, 0.012), OBSIDIAN, { at: [0, -0.68, -0.84], rot: ACROSS });
  b.box(0.42, 0.022, 0.05, GUNMETAL, { at: [0, -0.665, -0.82] });
  for (const s of [1, -1]) {
    b.box(0.045, 0.045, 0.96, IRON, { at: [s * 0.54, -1.02, -0.62], rot: [0.5, 0, s * -0.08] });
  }
}

/** Two linked glare shields retract into the roof when the hydraulic circuit closes.
 * Leave the sight and the heading tape between them clear through the entire stroke. */
function glareShields(b: ModelBuilder): void {
  for (const side of [-1, 1]) {
    const x = side * 0.614;
    b.solid(prism([[-0.263, 0.032], [-0.232, 0], [0.232, 0], [0.263, 0.032], [0.263, 0.29], [-0.263, 0.29]], 0.046, 0.009),
      IRON, { at: [x, 0.574, -0.736] });
    b.box(0.49, 0.065, 0.034, GUNMETAL, { at: [x, 0.621, -0.701] });
    b.box(0.385, 0.038, 0.018, DARK, { at: [x, 0.62, -0.682] });
    for (let i = 0; i < 8; i++) {
      b.box(0.018, 0.03, 0.014, STEEL, { at: [side * (0.45 + i * 0.029), 0.62, -0.671], rot: [0, 0, side * 0.28] });
    }
    for (const offset of [-0.216, 0.216]) {
      b.cyl(0.014, 0.014, 0.018, 6, STEEL, { at: [x + offset, 0.62, -0.681], rot: [Math.PI / 2, 0, 0] });
      b.box(0.043, 0.23, 0.046, OBSIDIAN, { at: [x + offset, 0.775, -0.689] });
    }
    b.glow(new THREE.BoxGeometry(0.094, 0.009, 0.012), AMBER, 1.45, { at: [side * 0.738, 0.62, -0.669] });
    for (let i = 0; i < 3; i++) {
      b.box(0.37, 0.022, 0.024, GUNMETAL, { at: [x, 0.688 + 0.045 * i, -0.706] });
    }
  }
}

/** Progressive canopy crack overlays (levels 1..3), rendered just inside the front glass. */
function makeCrackLayer(segments: readonly (readonly [number, number, number, number])[], opacity: number): THREE.LineSegments {
  const verts: number[] = [];
  for (const [x1, y1, x2, y2] of segments) {
    verts.push(x1, y1, -0.76, x2, y2, -0.76);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  const mat = new THREE.LineBasicMaterial({ color: '#d8eeff', transparent: true, opacity, depthTest: false, fog: false });
  const lines = new THREE.LineSegments(geo, mat);
  lines.visible = false;
  lines.renderOrder = 91;
  return lines;
}

const CRACK_SETS: readonly (readonly (readonly [number, number, number, number])[])[] = [
  // Stage 1 (< 70% hull): upper-right impact star.
  [
    [0.68, 0.36, 0.96, 0.54], [0.68, 0.36, 0.88, 0.16], [0.68, 0.36, 0.48, 0.46],
    [0.68, 0.36, 0.56, 0.18], [0.48, 0.46, 0.34, 0.58], [0.88, 0.16, 1.0, 0.04],
  ],
  // Stage 2 (< 45% hull): lower-left fracture spreading inward.
  [
    [-0.64, -0.32, -0.96, -0.46], [-0.64, -0.32, -0.42, -0.48], [-0.64, -0.32, -0.46, -0.1],
    [-0.64, -0.32, -0.84, -0.06], [-0.46, -0.1, -0.28, 0.02], [-0.84, -0.06, -0.98, 0.14],
  ],
  // Stage 3 (< 20% hull): heavy spiderweb across top-left and lower-right edges.
  [
    [-0.58, 0.34, -0.92, 0.54], [-0.58, 0.34, -0.3, 0.42], [-0.58, 0.34, -0.48, 0.12],
    [-0.3, 0.42, -0.1, 0.56], [0.56, -0.34, 0.92, -0.5], [0.56, -0.34, 0.34, -0.2],
    [0.56, -0.34, 0.72, -0.08], [0.34, -0.2, 0.18, -0.38],
  ],
];

export interface StandInOptions {
  /** Parked / empty standby crouch with amber visor optics. */
  parked?: boolean;
  ignition?: number;
  display?: number;
  airborne?: boolean;
  stomping?: boolean;
  /** Resolve the running gear after the arms have submitted this frame's melee pose. */
  deferGear?: boolean;
  /** Jump jets currently burning: lights twin thruster exhaust cones. */
  jets?: boolean;
  /** 0..3 progressive cockpit canopy crack overlay stage. */
  cracks?: number;
  /** True while flying (Jump-Jet or Afterburner). */
  flying?: boolean;
  /** True while in Afterburner jet mode (legs fold back, wings deploy). */
  jetMode?: boolean;
  /** True while hovering (Rotor Engine or Aero-Quad mid-air hover). */
  hover?: boolean;
  /** True when rolling on Treads. */
  treads?: boolean;
  /** 0..1 forward torso dive pitch during an angled Pile-Driver dive-slam (also flares thrusters in 3P). */
  diveTilt?: number;
  /** Frame delta time in seconds for animated attachments. */
  dt?: number;
  /** Visual hover lift above feet (e.g. Mag-Skiff Hover Hull = 0.65). */
  hoverHeight?: number;
  /** Active Core Expansion visual state (Nova / Aegis / Dome / Last-Stand). */
  expansion?: ExpansionVisualState | null;
  /** Engine extra animation telemetry (blink/redline/assault). */
  charging?: boolean;
  redline?: number;
  dashDirX?: number;
  dashDirZ?: number;
  /** Leg extra animation telemetry (wheels drift / hover / aero-quad). */
  turnRate?: number;
  speed?: number;
  /** Direction for rigs posed in a stationary parent, such as PvP vehicle replicas. */
  velocity?: THREE.Vector3;
  /** Camera pitch for subtle head-tracking animation. */
  aimPitch?: number;
}

/** The Frame's full procedural exterior & cockpit rig, posed every frame. */
export class StandIn {
  readonly cockpit: THREE.Group;
  readonly windshield: Windshield;
  readonly torso: THREE.Group;
  readonly legs = new THREE.Group();
  private readonly materials: ModelMaterials;
  private cockpitStandard: THREE.Group;
  private shields!: THREE.Group;
  readonly hull: THREE.Group;
  hatch: RearHatch;
  private readonly optics = new CabinOptics(rolledSteel());
  private hullCore: THREE.Group;

  private readonly headAnchor = new THREE.Group();
  /** Slot 0..2 shoulder mount anchors on the hull; each holds cached shoulder weapon meshes. */
  private readonly shoulderAnchors: THREE.Group[] = [];
  private shoulderCache: Partial<Record<ShoulderKind, THREE.Group>>[] = [{}, {}, {}];
  private readonly visorActive: THREE.Mesh;
  private readonly visorActiveMat: THREE.MeshBasicMaterial;
  private readonly visorStandby: THREE.Mesh;
  private readonly visorStandbyMat: THREE.MeshBasicMaterial;
  private readonly jetCones: THREE.Mesh[] = [];
  private readonly jetConeMat: THREE.MeshBasicMaterial;
  private readonly cracks: THREE.LineSegments[] = [];
  private readonly lastFeet = new THREE.Vector3();
  private legsCache: Partial<Record<GaitKind, LegsVisual | null>> = {};
  private activeLegs: LegsVisual | null = null;
  private cockpitCache: Partial<Record<FramePartId, CockpitVisual | null>> = {};
  private activeCockpit: CockpitVisual | null = null;
  private headCache: Partial<Record<HeadKind, HeadVisual | null>> = {};
  private activeHead: HeadVisual | null = null;
  private engineCache: Partial<Record<DriveKind, EngineVisual | null>> = {};
  private activeEngine: EngineVisual | null = null;
  private readonly expansions: ExpansionVisuals;
  get finish(): FramePalette { return this.palette; }
  private palette: FramePalette = BUREAU_PALETTE;
  private paletteSig: string = paletteKey(BUREAU_PALETTE);
  private hoverClock = 0;
  /** Seconds since a pilot took the machine out of its parked crouch. */
  awake = Infinity;
  readonly motion = new FrameMotion();
  private options?: StandInOptions;
  private gearSink = 0;
  private gearYaw = 0;
  private viewYaw = 0;
  private kneel = 0;
  private collapse = 0;
  private limpSide: -1 | 0 | 1 = 0;

  constructor(materials: ModelMaterials, scene: THREE.Scene) {
    this.materials = frameMaterials(materials);
    this.cockpit = new THREE.Group();
    this.windshield = new Windshield(materials.ctx.render.lights);
    this.cockpit.add(this.windshield.pane);
    this.cockpit.name = 'frame.cockpit';
    this.cockpitStandard = this.buildCockpitStandard();
    this.cockpit.add(this.cockpitStandard);
    for (let i = 0; i < CRACK_SETS.length; i++) {
      const layer = makeCrackLayer(CRACK_SETS[i]!, 0.34 + i * 0.12);
      this.cockpit.add(layer);
      this.cracks.push(layer);
    }

    this.hull = new THREE.Group();
    this.hullCore = this.buildHullCore();
    this.hatch = new RearHatch(this.materials, this.palette, this.optics);
    this.hull.add(this.hullCore, this.hatch.root);

    this.headAnchor.position.set(FRAME_PLACES.head[0], FRAME_PLACES.head[1], FRAME_PLACES.head[2]);
    this.hull.add(this.headAnchor);

    for (let i = 0; i < FRAME_PLACES.shoulders.length; i++) {
      const anchor = new THREE.Group();
      const pos = FRAME_PLACES.shoulders[i]!;
      anchor.position.set(pos[0], pos[1], pos[2]);
      this.hull.add(anchor);
      this.shoulderAnchors.push(anchor);
    }

    const pd = frameBuilder(this.palette);
    SHOULDER_MODELS.pod6(pd);
    const podGroup = this.materials.group(pd);
    this.shoulderAnchors[0]!.add(podGroup);
    this.shoulderCache[0]!.pod6 = podGroup;

    // Dual-state glowing canopy visor slit (primary glow when active, secondary glow when parked/empty).
    const visorGeo = new THREE.BoxGeometry(0.91, 0.052, 0.055);
    this.visorActiveMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(RED).multiplyScalar(4.2), toneMapped: false });
    this.visorActive = new THREE.Mesh(visorGeo, this.visorActiveMat);
    this.visorActive.position.set(0, 1.32, -2.24);
    this.visorActive.rotation.x = -0.14;
    this.hull.add(this.visorActive);

    this.visorStandbyMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(AMBER).multiplyScalar(3.4), toneMapped: false });
    this.visorStandby = new THREE.Mesh(visorGeo, this.visorStandbyMat);
    this.visorStandby.position.copy(this.visorActive.position);
    this.visorStandby.rotation.copy(this.visorActive.rotation);
    this.visorStandby.visible = false;
    this.hull.add(this.visorStandby);

    // Twin dynamic thruster flame cones under the back jet bells.
    const coneGeo = new THREE.ConeGeometry(0.3, 1.6, 14, 8, true);
    coneGeo.rotateZ(Math.PI).translate(0, -0.8, 0);
    // Bright throat fading into transparent exhaust. Retain the livery tint and one mesh per bell.
    const points = coneGeo.getAttribute('position');
    const colors = new THREE.BufferAttribute(new Float32Array(points.count * 4), 4);
    for (let i = 0; i < points.count; i++) {
      const heat = clamp(1 + points.getY(i) / 1.6);
      const glow = 0.6 + 3 * heat ** 4;
      colors.setXYZW(i, glow, glow, glow, heat ** 1.35);
    }
    coneGeo.setAttribute('color', colors);
    this.jetConeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ff8828').multiplyScalar(3.5), transparent: true, opacity: 0.85, side: THREE.DoubleSide,
      toneMapped: false, depthWrite: false, vertexColors: true, blending: THREE.AdditiveBlending,
    });
    for (let i = 0; i < DEFAULT_JET_NOZZLES.length; i++) {
      const n = DEFAULT_JET_NOZZLES[i]!;
      const s = i === 0 ? -1 : 1;
      const cone = new THREE.Mesh(coneGeo, this.jetConeMat);
      cone.position.set(n[0], n[1], Math.min(n[2], 1.78));
      cone.rotation.set(0.22, 0, s * -0.1);
      cone.visible = false;
      this.hull.add(cone);
      this.jetCones.push(cone);
    }

    this.torso = new THREE.Group();
    this.torso.name = 'frame.torso';
    this.torso.add(this.hull, this.hatch.cabin.root);
    this.hatch.cabin.fit([this.cockpitStandard], this.shields);

    this.expansions = new ExpansionVisuals(scene);
    this.torso.add(this.expansions.root);

    this.activeLegs = this.legsVisualFor('walker');
    this.activeLegs!.group.visible = true;
    this.activeHead = this.headVisualFor('standard');
    this.activeHead!.group.visible = true;
    this.legs.name = 'frame.legs';
    for (const g of [this.cockpit, this.torso, this.legs]) {
      g.visible = false;
      scene.add(g);
    }
  }

  /** Active torso hardpoints (arms, shoulders, head, eye, jets) for the equipped chassis. */
  get places(): ChassisPlaces {
    return this.activeCockpit?.places ?? STANDARD_CHASSIS_PLACES;
  }

  private buildCockpitStandard(): THREE.Group {
    const c = frameBuilder(this.palette);
    cockpit(c);
    const interior = this.materials.group(c, this.materials.nearby);
    const b = frameBuilder(this.palette);
    glareShields(b);
    this.shields = this.materials.group(b, this.materials.nearby);
    interior.add(this.shields);
    return interior;
  }

  private buildHullCore(): THREE.Group {
    const h = frameBuilder(this.palette);
    bureauHull(h);
    return fitBulkhead(this.materials.group(h));
  }

  /** Rebuilds base geometry and clears cached modular attachments when the active paint livery changes. */
  private applyPalette(next: FramePalette): void {
    const sig = paletteKey(next);
    if (sig === this.paletteSig) return;
    this.palette = next;
    this.paletteSig = sig;

    // Retint dynamic glow materials (visor & thruster cones & expansion shells).
    this.visorActiveMat.color.set(next.glow).multiplyScalar(4.2);
    this.visorStandbyMat.color.set(next.secondaryGlow).multiplyScalar(3.4);
    this.jetConeMat.color.set(next.thruster).multiplyScalar(3.5);
    this.expansions.setPalette(next);

    // Palette changes invalidate the merged vertex colours. Release the replaced buffers and
    // attachment-only materials, preserving the shared material set used by the rack and hull.
    const release = (root: THREE.Group) => {
      root.removeFromParent();
      root.traverse(obj => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.geometry.dispose();
        for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) {
          if (m !== this.materials.solid && m !== this.materials.nearby && m !== this.materials.glow) m.dispose();
        }
      });
    };
    release(this.cockpitStandard);
    this.cockpitStandard = this.buildCockpitStandard();
    this.cockpit.add(this.cockpitStandard);

    release(this.hatch.root);
    this.hatch.cabin.dispose();
    release(this.hullCore);
    this.hullCore = this.buildHullCore();
    this.hatch = new RearHatch(this.materials, this.palette, this.optics);
    this.hull.add(this.hullCore, this.hatch.root);
    this.torso.add(this.hatch.cabin.root);

    // Clear modular caches so every equipped attachment rebuilds in the new palette.
    for (let slot = 0; slot < this.shoulderAnchors.length; slot++) {
      for (const mesh of Object.values(this.shoulderCache[slot]!)) if (mesh) release(mesh);
      this.shoulderCache[slot] = {};
    }
    for (const lv of Object.values(this.legsCache)) if (lv) release(lv.group);
    this.legsCache = {};
    this.activeLegs = null;

    for (const cv of Object.values(this.cockpitCache)) {
      if (cv?.exterior) release(cv.exterior);
      if (cv?.interior) release(cv.interior);
    }
    this.cockpitCache = {};
    this.activeCockpit = null;

    for (const hv of Object.values(this.headCache)) if (hv) release(hv.group);
    this.headCache = {};
    this.activeHead = null;

    for (const ev of Object.values(this.engineCache)) if (ev) release(ev.group);
    this.engineCache = {};
    this.activeEngine = null;
  }

  /** Syncs anchor transforms (head, shoulders, jet nozzles) to the active chassis hardpoints. */
  private syncHardpoints(): void {
    const p = this.places;
    this.headAnchor.position.set(p.head[0], p.head[1], p.head[2]);
    for (let i = 0; i < this.shoulderAnchors.length; i++) {
      const pos = p.shoulders[i] ?? FRAME_PLACES.shoulders[i]!;
      this.shoulderAnchors[i]!.position.set(pos[0], pos[1], pos[2]);
    }
    const nozzles = p.jetNozzles ?? DEFAULT_JET_NOZZLES;
    for (let i = 0; i < this.jetCones.length; i++) {
      const n = nozzles[i] ?? DEFAULT_JET_NOZZLES[i]!;
      this.jetCones[i]!.position.set(n[0], n[1], Math.min(n[2], 1.78));
    }
  }

  /** Updates modular chassis, head, shoulder, leg, engine, and paint livery visuals to match `loadout`. */
  setLoadout(loadout: FrameLoadout): void {
    const palette = resolvePalette(paintOf(loadout), loadout.customPaint);
    this.applyPalette(palette);

    const stats = frameStats(loadout);
    this.hatch.setGate(stats.openSeat);

    // Cockpit / full Chassis visual swap.
    const nextCockpit = this.cockpitVisualFor(loadout.cockpit);
    if (this.activeCockpit && this.activeCockpit !== nextCockpit) {
      if (this.activeCockpit.exterior) this.activeCockpit.exterior.visible = false;
      if (this.activeCockpit.interior) this.activeCockpit.interior.visible = false;
    }
    this.activeCockpit = nextCockpit;
    this.hullCore.visible = !(nextCockpit?.replacesHull);
    this.cockpitStandard.visible = !(nextCockpit?.hideStandardInterior);
    if (nextCockpit?.exterior) nextCockpit.exterior.visible = true;
    if (nextCockpit?.interior) nextCockpit.interior.visible = true;
    this.hatch.cabin.fit([nextCockpit?.hideStandardInterior ? undefined : this.cockpitStandard, nextCockpit?.interior], this.shields);
    this.syncHardpoints();

    // Head / Sensor Crown visual swap.
    const headKind = headOf(loadout);
    const nextHead = this.headVisualFor(headKind);
    if (this.activeHead && this.activeHead !== nextHead) this.activeHead.group.visible = false;
    this.activeHead = nextHead;
    if (nextHead) nextHead.group.visible = true;

    // Shoulder weapon visuals.
    const fitted = shouldersOf(loadout);
    for (let slot = 0; slot < this.shoulderAnchors.length; slot++) {
      const kind = fitted[slot];
      const cache = this.shoulderCache[slot]!;
      for (const existing of Object.values(cache)) if (existing) existing.visible = false;
      if (!kind) continue;
      let group = cache[kind];
      if (!group) {
        const b = frameBuilder(this.palette);
        SHOULDER_MODELS[kind](b);
        group = this.materials.group(b);
        this.shoulderAnchors[slot]!.add(group);
        cache[kind] = group;
      }
      group.visible = true;
    }

    this.motion.gait = stats.gait;
    this.motion.drive = stats.drive;
    // Legs visual swap.
    const nextLegs = this.legsVisualFor(stats.gait);
    if (this.activeLegs && this.activeLegs !== nextLegs) this.activeLegs.group.visible = false;
    this.activeLegs = nextLegs;
    if (nextLegs) nextLegs.group.visible = true;

    // Engine visual swap.
    const nextEngine = this.engineVisualFor(stats.drive);
    if (this.activeEngine && this.activeEngine !== nextEngine) this.activeEngine.group.visible = false;
    this.activeEngine = nextEngine;
    this.hatch.carry(nextEngine?.group);
    if (nextEngine) nextEngine.group.visible = true;
  }

  private legsVisualFor(gait: GaitKind): LegsVisual | null {
    if (Object.hasOwn(this.legsCache, gait)) return this.legsCache[gait] ?? null;
    let built: LegsVisual | null = null;
    if (gait === 'walker' || gait === 'hound') built = buildStruts(this.materials, FRAME_PLACES.hips, this.palette, gait);
    else if (gait === 'sprinter') built = buildSprinterLegs(this.materials, FRAME_PLACES.hips, this.palette);
    else if (gait === 'heavy') built = buildHeavyLegs(this.materials, FRAME_PLACES.hips, this.palette);
    else if (gait === 'treads') built = buildTreadsLegs(this.materials, FRAME_PLACES.hips, this.palette);
    else if (gait === 'spider') built = buildSpiderLegs(this.materials, FRAME_PLACES.hips, this.palette);
    else if (gait === 'hover') built = buildHoverLegs(this.materials, FRAME_PLACES.hips, this.palette);
    else if (gait === 'wheels') built = buildWheelLegs(this.materials, FRAME_PLACES.hips, this.palette);
    else if (gait === 'aeroQuad') built = buildAeroQuadLegs(this.materials, FRAME_PLACES.hips, this.palette);
    if (built) {
      built.group.visible = false;
      this.legs.add(built.group);
    }
    this.legsCache[gait] = built;
    return built;
  }

  private cockpitVisualFor(id: FramePartId): CockpitVisual | null {
    if (id === 'cockpitStandard') return null;
    if (Object.hasOwn(this.cockpitCache, id)) return this.cockpitCache[id] ?? null;
    const built = buildChassisVisual(id, this.materials, this.palette);
    if (built?.exterior) {
      built.exterior.visible = false;
      this.hull.add(fitBulkhead(built.exterior));
    }
    if (built?.interior) {
      built.interior.visible = false;
      this.cockpit.add(built.interior);
    }
    this.cockpitCache[id] = built;
    return built;
  }

  private headVisualFor(head: HeadKind): HeadVisual | null {
    if (Object.hasOwn(this.headCache, head)) return this.headCache[head] ?? null;
    const built = buildHeadVisual(head, this.materials, this.palette);
    if (built) {
      built.group.visible = false;
      this.headAnchor.add(built.group);
    }
    this.headCache[head] = built;
    return built;
  }

  private engineVisualFor(drive: DriveKind): EngineVisual | null {
    if (drive === 'jets') return null;
    if (Object.hasOwn(this.engineCache, drive)) return this.engineCache[drive] ?? null;
    const built = buildEngineVisual(drive, this.materials, this.palette);
    if (built) {
      built.group.visible = false;
      // Move the manifold forward under the seat pan. Outboard gimbals and
      // the coaxial rotors keep their full travel.
      built.group.position.z -= drive === 'assault' ? 1.45 : drive === 'afterburner' ? 1.1 : 0.64;
      this.hull.add(built.group);
    }
    this.engineCache[drive] = built;
    return built;
  }

  get hasPads(): boolean { return !!this.activeLegs?.pads; }

  triggerSweep(): void {
    this.motion.sweepTime = 0;
    this.activeLegs?.sweep?.();
  }

  triggerPulse(): void { this.motion.pulseTime = 0; }

  /** Dust follows the rendered support pair. Gameplay still counts one crush per full stride. */
  contacts(stride: number, previous: number, emit: (at: THREE.Vector3) => void): boolean {
    const phase = Math.floor(stride * 2);
    const pads = this.activeLegs?.pads;
    if (!pads || phase === Math.floor(previous * 2)) return false;
    this.eachPad(emit, phase % 2);
    return true;
  }

  /** World ground contacts for a support pair, or all skids during a boost. */
  eachPad(emit: (at: THREE.Vector3) => void, pair?: number): void {
    const pads = this.activeLegs?.pads;
    if (!pads) return;
    for (let i = 0; i < pads.length; i++) {
      if (pair !== undefined && i !== pair) continue;
      for (const pad of pads[i]!) {
        _contact.copy(pad).applyQuaternion(this.legs.quaternion).add(this.legs.position);
        _contact.y = this.legs.position.y;
        emit(_contact);
      }
    }
  }

  /** Sets non-stride mechanical poses: kneeling (0..1), collapse (0..1), canopy cracks (0..3), leg limp and pod damage. */
  setPoseState(kneel: number, collapse: number, cracks: number, limpSide: -1 | 0 | 1, podDown: boolean): void {
    this.kneel = clamp(kneel);
    this.collapse = clamp(collapse);
    this.limpSide = limpSide;
    this.setCracks(cracks);
    this.shoulderAnchors[0]!.rotation.set(podDown ? 0.36 : 0, 0, podDown ? -0.4 : 0);
  }

  /**
   * `stride` counts full cycles. The left foot plants at integers, the right halfway through. `walk` is 0..1 of a full walk, which sets
   * how far the legs swing. `sink` lowers the hull on its legs and `sway` moves it along its right, the eye with it.
   * `inside` hides the hull round the eye and shows the cockpit. Writes the eye into `eye`.
   */
  pose(
    feet: THREE.Vector3, legYaw: number, viewYaw: number, stride: number, walk: number, sink: number, sway: number,
    inside: boolean, eye: THREE.Vector3, options?: StandInOptions,
  ): void {
    const dt = options?.dt ?? 1 / 60;
    const parked = options?.parked === true;
    const m = this.motion;
    m.sample(dt, stride, walk, legYaw, viewYaw, feet, this.lastFeet, options);
    this.lastFeet.copy(feet);
    this.options = options;
    this.gearYaw = legYaw;
    this.viewYaw = viewYaw;
    const diveTilt = clamp(options?.diveTilt ?? 0);
    const hoverHeight = options?.hoverHeight ?? 0;
    this.hoverClock += dt;
    const hoverLift = hoverHeight > 0 && !parked && this.collapse < 0.2
      ? hoverHeight + Math.sin(this.hoverClock * 3.2) * 0.08
      : 0;
    this.awake = parked ? 0 : this.awake + dt;
    const low = this.awake < STAND_SECONDS ? crouch(this.awake) : 0;
    const standby = this.awake < WAKE_SECONDS || this.kneel > 0.1 || this.collapse > 0.1;
    const effectiveSink = sink - 0.42 * low - this.kneel * 1.35 - this.collapse * 1.9 + hoverLift;
    this.gearSink = effectiveSink - hoverLift + m.lift;
    const limpRoll = this.limpSide * 0.08 * (0.4 + 0.6 * Math.abs(Math.sin(stride * Math.PI)));
    const p = this.places;

    this.legs.visible = this.torso.visible = true;
    this.legs.position.set(feet.x, feet.y + hoverLift, feet.z);
    this.legs.rotation.y = legYaw;
    this.torso.position.set(feet.x + Math.cos(viewYaw) * sway, feet.y + FRAME_PLACES.hips + effectiveSink, feet.z - Math.sin(viewYaw) * sway);
    this.torso.rotation.set(
      (p.posturePitch ?? 0) - 0.1 * low + m.pitch - diveTilt * 0.42 + this.kneel * 0.22 + this.collapse * 0.42,
      viewYaw + m.twist,
      m.bank + limpRoll + this.collapse * 0.26,
      'YXZ',
    );
    // Keep the sight stable as the chassis counter-rotates under it.
    eye.set(...p.eye).applyAxisAngle(_up, viewYaw).add(this.torso.position);
    this.torso.position.y += m.lift;

    this.hull.visible = !inside && !this.optics.inside;
    this.cockpit.visible = inside;
    this.cockpit.position.copy(eye);
    this.cockpit.rotation.set(0, viewYaw, 0);

    const hideVisor = this.activeCockpit?.hideStandardVisor === true || this.activeCockpit?.replacesHull === true;
    this.visorActive.visible = !hideVisor && !standby;
    this.visorStandby.visible = !hideVisor && standby;
    // The eye opens from the middle outwards.
    const iris = clamp((this.awake - WAKE_SECONDS) / 0.3);
    this.visorActive.scale.x = 0.04 + 0.96 * iris * (2 - iris);
    if (this.activeCockpit?.visorActive) {
      this.activeCockpit.visorActive.visible = !standby;
      this.activeCockpit.visorActive.scale.x = this.visorActive.scale.x;
    }
    if (this.activeCockpit?.visorStandby) this.activeCockpit.visorStandby.visible = standby;

    if (options?.cracks !== undefined) this.setCracks(options.cracks);

    this.expansions.sync(options?.expansion ?? null, dt, inside);

    if (this.activeHead?.pose) {
      this.activeHead.pose(0, options?.aimPitch ?? 0, dt, standby);
    }

    if (!options?.deferGear) this.finishGear();
  }

  /** Once per frame, after aim and any arm action. The waist can move while the support pads stay planted. */
  finishGear(strike?: StrikePose): void {
    const m = this.motion, o = this.options;
    m.strike = strike;
    const thrust = strike?.thrust ?? 0;
    const jets = !!o?.jets || thrust > 0.07;
    const jetMode = !!o?.jetMode;
    const inside = m.inside = this.cockpit.visible;
    if (inside) {
      const ignition = o?.ignition ?? 1, elapsed = DISPLAY_SECONDS + ignition * EQUIPMENT_SECONDS, calm = calmStartup();
      this.shields.position.y = -0.046 - 0.13 * (1 - (ignition >= 1 ? 1 : calm ? smoothstep(0.26, 0.54, ignition) : shieldLift(elapsed)));
      // The cab moves on its dampers around the eye. The reticle and the camera remain on the pilot's aim.
      this.cockpit.position.y += clamp(m.lift * 0.11, -0.06, 0.04) + (ignition > 0 && ignition < 1 && !calm ? shudder(elapsed) : 0);
      this.cockpit.rotation.set(
        (o?.aimPitch ?? 0) + m.pitch * 0.105 + (strike?.pitch ?? 0) * 0.095 - (strike?.boot ?? 0) * 0.12,
        this.viewYaw + (strike?.twist ?? 0) * 0.092,
        m.bank * 0.16 + (strike?.bank ?? 0) * 0.24, 'YXZ',
      );
    }
    if (this.windshield.pane.visible || (inside && o?.display !== undefined && o.display < 1)) {
      this.windshield.update(this.cockpit, o?.display ?? 1, o?.ignition ?? 1);
    }
    const burn = jets || m.flying || jetMode || (o?.diveTilt ?? 0) > 0.15 || m.rush > 0.05;
    const boost = Math.max(m.rush, m.flight, thrust);
    for (let i = 0; i < this.jetCones.length; i++) {
      const cone = this.jetCones[i]!;
      cone.visible = burn && !inside;
      if (!cone.visible) continue;
      const pulse = 0.91 + Math.sin(this.hoverClock * 49 + i * 2.1) * 0.11;
      cone.rotation.set(-0.15 + 0.83 * m.dashDirZ - 0.94 * thrust - 0.62 * m.flight,
        0, (i === 0 ? -0.13 : 0.13) - 0.82 * m.dashDirX);
      const level = 1 + 0.27 * boost;
      cone.scale.set(level, (1.4 + boost * 1.42 + m.climb * 0.34 + m.rush * clamp(m.speed / 26)) * pulse, level);
    }
    this.activeEngine?.pose(m.dt, jets, m.flying, m.hovering, jetMode, m.stride, inside, m);
    const kick = Math.min(1, (strike?.knee ?? 0) + (strike?.boot ?? 0));
    this.legs.rotation.y = this.gearYaw + wrapAngle(this.viewYaw - this.gearYaw) * kick + (strike?.turn ?? 0);
    if (strike && (strike.lift || strike.advance)) {
      // The short jump is visual. The swept walker and the pilot's aim stay in their own reference frame.
      this.legs.position.x -= Math.sin(this.viewYaw) * strike.advance;
      this.legs.position.z -= Math.cos(this.viewYaw) * strike.advance;
      this.legs.position.y += strike.lift * (inside ? 0.39 : 1);
    }
    this.activeLegs?.pose(m.stride, m.walk, this.gearSink + (strike?.height ?? 0), this.kneel, this.collapse,
      this.limpSide, !!o?.parked, jetMode, m);
  }

  /** Reveal 0..3 progressive crack layers on the inner cockpit glass. */
  setCracks(stage: number): void {
    const suppress = this.activeCockpit?.hideStandardInterior === true;
    for (let i = 0; i < this.cracks.length; i++) this.cracks[i]!.visible = !suppress && i < stage;
  }

  /** In torso space to the world, from the last `pose`. */
  place(local: readonly [number, number, number], out: THREE.Vector3): THREE.Vector3 {
    out.set(...local);
    // Keep the pilot camera level. External mounts follow pitch and roll as the hull banks.
    if (local === this.places.eye) out.applyAxisAngle(_up, this.torso.rotation.y);
    else out.applyQuaternion(this.torso.quaternion);
    return out.add(this.torso.position);
  }

  /** The local pilot's eye has passed the hatch: the cab is all round it, and the hull it does not fit in is hidden. */
  enterCabin(on: boolean): void {
    if (this.optics.inside === on) return;
    this.optics.inside = on;
    this.hull.visible = !on && !this.cockpit.visible;
  }

  hide(): void {
    this.cockpit.visible = this.torso.visible = this.legs.visible = false;
    this.windshield.hide();
    this.expansions.hide();
  }
}

const _contact = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
