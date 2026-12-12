/**
 * ARBITRATION (PVP): what lies on the map, drawn (docs/proposals/pvp.md section 4): weapon pads, the Tier 3 drop pod,
 * capsules, jump pads, weapons the dead dropped, and the objectives' rings, walls and flags.
 *
 * The server owns all of it. This file draws `S2C_PICKUP_STATE` and `S2C_OBJECTIVE_STATE`, counts the timers down between
 * messages, and asks (`onPickupRequest`) when the local player stands on something that is ready. Jump pads are the one
 * thing it acts on alone: the launch is predicted here (`onJumpPad`) because waiting a round trip for it would feel wrong,
 * and the server sees the result in the next input.
 *
 * Cost: every kind of thing is one instanced mesh with a shared material, so a map with sixty pads is about sixteen draws.
 * No lights at all. Cold steel pads; the only colour is the ring that says what a pad holds (cool for Tier 1, amber for
 * Tier 2, ember for the Tier 3 pod), the capsule's own colour, and the two sides' colours on objectives.
 *
 * What the ids mean, as the Quick Host sends them (p2pHost.ts) and as this file reads them:
 *   weapon     index into `layout.weaponPickups` (Tier 1 and 2 pads)
 *   orbital    index into `layout.weaponPickups` of a Tier 3 pad; `pos` is where this pod lands
 *   capsule    index into `layout.capsules`
 *   dropped    the server's own id; `pos` is where it lies; `timerMs` is how long it stays
 *   control_point, hill   index into `layout.controlPoints`
 *   flag       0 is team A's flag, 1 team B's; `carrier` is who has it; no carrier and `timerMs` > 0 is lying on the ground
 *   bomb_site  index into `layout.bombSites`; `owner` is the side whose bomb is planted, `timerMs` its fuse
 *
 * There is no Time Warp capsule: PVP has no slow motion. A capsule of a kind not in `PVP_CAPSULES` is not drawn.
 */
import * as THREE from 'three';
import type { WeaponId } from '../core/gameplay';
import { WEAPONS } from '../weapons/data';
import { PVP_CAPSULES, PVP_PICKUP_TIERS, PVP_VITALS } from './balance';
import { PVP_WEAPON_SHAPES, buildWeaponShapeGeometry, weaponShapeOf } from './hitboxes';
import type {
  JumpPadDef, PvpCapsuleKind, PvpMapLayout, PvpObjectiveState, PvpPickupState, PvpPickupTier, PvpTeam, Vec3, WeaponPickupPad,
} from './types';

// ---------------------------------------------------------------------------------------------
// Colours and numbers
// ---------------------------------------------------------------------------------------------

/** The ring round a pad, by what it holds. */
export const PVP_TIER_COLOR: Readonly<Record<PvpPickupTier, number>> = { 1: 0x7fc4e8, 2: 0xffa033, 3: 0xff5a26 };
/** One colour a capsule, far apart on the wheel so none is mistaken for another. */
export const PVP_CAPSULE_COLOR: Readonly<Record<PvpCapsuleKind, number>> = {
  health: 0x4ade80, armor: 0x60a5fa, ammo: 0xfacc15, overcharge: 0xff5a26, speed: 0xc084fc,
};
/** The sides on objectives. 0: nobody's. */
export const PVP_OBJECTIVE_COLOR: Readonly<Record<PvpTeam, number>> = { 0: 0x9db0bd, 1: 0x38bdf8, 2: 0xf43f5e };

const TELEGRAPH_MS = PVP_PICKUP_TIERS[3].telegraphSec * 1000;
/** The last of the warning, in which the pod is seen coming down. */
const POD_FALL_MS = 1400;
const POD_FALL_FROM_M = 220;
const IMPACT_SEC = 0.8;
/** Metres from a pad's middle, on the ground, within which the player is on it. */
const PAD_REACH_M = 1.7;
const DROP_REACH_M = 1.5;
const POD_REACH_M = 2.2;
const PAD_REACH_Y = 2.6;
const REQUEST_EVERY_SEC = 0.4;
const JUMP_PAD_REARM_SEC = 0.5;
const MAX_ORBITALS = 8;
const MAX_DROPPED = 32;

export type PvpOrbitalPhase = 'idle' | 'beacon' | 'falling' | 'impact' | 'open' | 'gone';

export interface PvpPadView {
  /** The pad's index in the layout: the id on the wire. */
  id: number;
  def: WeaponPickupPad;
  tier: PvpPickupTier;
  state: PvpPickupState['state'];
  weapon: WeaponId | null;
  timerMs: number;
  /** The whole wait this timer started from, for the radial ring. */
  totalMs: number;
  askIn: number;
}

export interface PvpCapsuleView {
  id: number;
  kind: PvpCapsuleKind;
  pos: Vec3;
  state: PvpPickupState['state'];
  timerMs: number;
  totalMs: number;
  askIn: number;
}

export interface PvpOrbitalView {
  id: number;
  pos: [number, number, number];
  state: PvpPickupState['state'];
  phase: PvpOrbitalPhase;
  weapon: WeaponId | null;
  timerMs: number;
  /** Seconds since it landed, while the shock ring runs. */
  impactT: number;
  /** 0 shut .. 1 open. */
  open: number;
  askIn: number;
}

export interface PvpDroppedView {
  id: number;
  pos: [number, number, number];
  weapon: WeaponId | null;
  ammo: number;
  timerMs: number;
  askIn: number;
}

export interface PvpObjectiveView extends PvpObjectiveState {
  radius: number;
  height: number;
}

/** One line of the HUD's pickup list. */
export interface PvpPickupHudRow {
  tier: PvpPickupTier;
  name: string;
  /** Seconds until it is up. 0: it is. */
  seconds: number;
  ready: boolean;
  /** A Tier 3 pod that has been announced and is on its way. */
  inbound: boolean;
}

export interface PvpPickupLocal {
  pos: { x: number; y: number; z: number };
  alive: boolean;
}

export interface PvpPickupVisualsOptions {
  layout?: PvpMapLayout | null;
  /** The local player stands on something that is ready: ask the server for it (`C2S_PICKUP_REQ`). */
  onPickupRequest?: (kind: PvpPickupState['kind'], id: number, weapon: WeaponId | null, ammo?: number) => void;
  /** The local player stepped on a jump pad: launch them now, with the pad's velocity. */
  onJumpPad?: (pad: JumpPadDef, velocity: THREE.Vector3) => void;
  /** A Tier 3 pod was announced: 15 s to the landing. For the Council's announcement and the HUD's banner. */
  onOrbitalInbound?: (view: PvpOrbitalView) => void;
  /** A Tier 3 pod hit the ground: for the blast, the dust and the sound. */
  onOrbitalImpact?: (view: PvpOrbitalView, at: THREE.Vector3) => void;
}

// ---------------------------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------------------------

const lathe = (profile: readonly (readonly [number, number])[], segments: number): THREE.BufferGeometry =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);

const ARC_VERT = /* glsl */ `
attribute float aFrac;
attribute vec3 aTint;
varying vec3 vLocal;
varying float vFrac;
varying vec3 vTint;
void main() {
  vLocal = position;
  vFrac = aFrac;
  vTint = aTint;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const ARC_FRAG = /* glsl */ `
varying vec3 vLocal;
varying float vFrac;
varying vec3 vTint;
void main() {
  // A turn clockwise from the pad's north, as a clock fills.
  float a = atan(vLocal.x, -vLocal.z) / 6.2831853 + 0.5;
  float on = step(a, vFrac);
  gl_FragColor = vec4(vTint * mix(0.14, 1.0, on), mix(0.35, 0.95, on));
  #include <colorspace_fragment>
}`;

function buildGeometries() {
  // The pad: a low bevelled disc with a raised lip and a sunk middle.
  const base = lathe([[0.001, 0.05], [0.55, 0.05], [0.6, 0.09], [0.84, 0.09], [0.9, 0.05], [0.94, 0], [0.001, 0]], 24);
  // The glowing ring that lies on a pad, a zone or a blast: radius 1, stretched by the instance.
  const ring = new THREE.TorusGeometry(1, 0.03, 4, 40);
  ring.rotateX(Math.PI / 2);
  // The flat band a timer fills.
  const arc = new THREE.RingGeometry(0.62, 0.8, 40, 1);
  arc.rotateX(-Math.PI / 2);
  // A capsule: a pill with a waist band.
  const capsule = lathe([[0.001, -0.3], [0.11, -0.27], [0.16, -0.18], [0.16, -0.03], [0.185, -0.02], [0.185, 0.02], [0.16, 0.03], [0.16, 0.18], [0.11, 0.27], [0.001, 0.3]], 12);
  // A jump pad's chevron: a four-sided band narrowing upward, seen as an arrowhead from every side.
  const chevron = new THREE.CylinderGeometry(0.2, 0.62, 0.22, 4, 1, true);
  // A column of light, one metre tall from its foot.
  const beam = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
  beam.translate(0, 0.5, 0);
  // The drop pod: a blunt heat shield, a waisted body, an open top. Petals close the top.
  const pod = lathe([[0.001, 0], [0.45, 0.04], [0.72, 0.22], [0.78, 0.5], [0.7, 1.15], [0.62, 1.2], [0.56, 1.15], [0.6, 0.55], [0.4, 0.3], [0.001, 0.26]], 12);
  const petalShape = new THREE.Shape();
  petalShape.moveTo(-0.34, 0); petalShape.lineTo(0.34, 0); petalShape.lineTo(0.2, 0.7); petalShape.lineTo(0.05, 0.86); petalShape.lineTo(-0.05, 0.86); petalShape.lineTo(-0.2, 0.7);
  petalShape.closePath();
  const petal = new THREE.ExtrudeGeometry(petalShape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1, steps: 1 });
  petal.translate(0, 0, -0.025);
  // A zone's wall: bright at the ground, gone by the top.
  const wall = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true);
  wall.translate(0, 0.5, 0);
  const wallColor = new Float32Array(wall.getAttribute('position').count * 3);
  const wallPos = wall.getAttribute('position');
  for (let i = 0; i < wallPos.count; i++) {
    const k = Math.pow(1 - wallPos.getY(i), 2);
    wallColor[i * 3] = wallColor[i * 3 + 1] = wallColor[i * 3 + 2] = k;
  }
  wall.setAttribute('color', new THREE.BufferAttribute(wallColor, 3));
  // A flag: a tapered pole with a finial, and a swallow-tailed pennant.
  const pole = lathe([[0.001, 0], [0.09, 0], [0.09, 0.05], [0.03, 0.1], [0.022, 2.5], [0.05, 2.55], [0.001, 2.64]], 8);
  const clothShape = new THREE.Shape();
  clothShape.moveTo(0, 0); clothShape.lineTo(0.9, 0.08); clothShape.lineTo(0.66, 0.3); clothShape.lineTo(0.9, 0.52); clothShape.lineTo(0, 0.6);
  clothShape.closePath();
  const cloth = new THREE.ExtrudeGeometry(clothShape, { depth: 0.012, bevelEnabled: false, steps: 1 });
  cloth.translate(0.03, 1.85, -0.006);
  return { base, ring, arc, capsule, chevron, beam, pod, petal, wall, pole, cloth };
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _c = new THREE.Color();
const IDENTITY_Q = new THREE.Quaternion();

/** An instanced mesh that is filled again every frame: `begin`, `add` as many as there are, `end`. Shared with streaks.ts. */
export class PvpBatch {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, readonly capacity: number, name: string, colored: boolean) {
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.name = name;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (colored) this.mesh.setColorAt(0, _c.set(0xffffff));
  }
  begin(): void { this.n = 0; }
  get count(): number { return this.n; }
  /** Position, rotation, scale; and a colour times `gain`, where the mesh has colours. */
  add(x: number, y: number, z: number, q: THREE.Quaternion, sx: number, sy: number, sz: number, color = 0xffffff, gain = 1): number {
    if (this.n >= this.capacity) return -1;
    const i = this.n++;
    this.mesh.setMatrixAt(i, _m.compose(_p.set(x, y, z), q, _s.set(sx, sy, sz)));
    if (this.mesh.instanceColor) this.mesh.setColorAt(i, _c.set(color).multiplyScalar(gain));
    return i;
  }
  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------------------------
// The visuals
// ---------------------------------------------------------------------------------------------

export class PvpPickupVisuals {
  readonly root = new THREE.Group();
  layout: PvpMapLayout | null = null;
  /** Tier 1 and 2 pads, by their index in the layout. */
  readonly pads: PvpPadView[] = [];
  readonly capsules: PvpCapsuleView[] = [];
  /** Tier 3 pods, by id. */
  readonly orbitals = new Map<number, PvpOrbitalView>();
  readonly dropped = new Map<number, PvpDroppedView>();
  readonly objectives: PvpObjectiveView[] = [];
  jumpPads: JumpPadDef[] = [];

  private readonly options: PvpPickupVisualsOptions;
  private readonly geo = buildGeometries();
  private readonly weaponGeo: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly bases: PvpBatch;
  private readonly rings: PvpBatch;
  private readonly arcs: PvpBatch;
  private readonly arcFrac: THREE.InstancedBufferAttribute;
  private readonly arcTint: THREE.InstancedBufferAttribute;
  private readonly guns: PvpBatch[] = [];
  private readonly pills: PvpBatch;
  private readonly chevrons: PvpBatch;
  private readonly beams: PvpBatch;
  private readonly pods: PvpBatch;
  private readonly petals: PvpBatch;
  private readonly walls: PvpBatch;
  private readonly poles: PvpBatch;
  private readonly cloths: PvpBatch;
  private readonly padRearm = new Map<string, number>();
  private readonly launch = new THREE.Vector3();
  private readonly impactAt = new THREE.Vector3();
  private time = 0;
  private basesDirty = true;
  private disposed = false;

  constructor(readonly scene: THREE.Scene, options: PvpPickupVisualsOptions = {}) {
    this.options = options;
    this.root.name = 'pvp-pickups';
    const keep = <T extends THREE.Material>(m: T, name: string): T => {
      m.name = name;
      this.materials.push(m);
      return m;
    };
    const steel = keep(new THREE.MeshStandardMaterial({ color: 0x2c343f, roughness: 0.6, metalness: 0.2 }), 'pvp-pad-steel');
    const glow = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 'pvp-pad-glow');
    const light = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }), 'pvp-pad-light');
    const wall = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }), 'pvp-zone-wall');
    const gun = keep(new THREE.MeshStandardMaterial({ color: 0x4a5461, roughness: 0.45, metalness: 0.25, emissive: 0x0d1218 }), 'pvp-pad-gun');
    const pill = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 'pvp-capsule');
    const cloth = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, toneMapped: false }), 'pvp-flag-cloth');
    const arc = keep(new THREE.ShaderMaterial({ vertexShader: ARC_VERT, fragmentShader: ARC_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide }), 'pvp-pad-timer');

    const ARCS = 96;
    this.arcFrac = new THREE.InstancedBufferAttribute(new Float32Array(ARCS), 1);
    this.arcTint = new THREE.InstancedBufferAttribute(new Float32Array(ARCS * 3), 3);
    this.arcFrac.setUsage(THREE.DynamicDrawUsage);
    this.arcTint.setUsage(THREE.DynamicDrawUsage);
    this.geo.arc.setAttribute('aFrac', this.arcFrac);
    this.geo.arc.setAttribute('aTint', this.arcTint);

    this.bases = new PvpBatch(this.geo.base, steel, 192, 'pvp-pad-bases', false);
    this.rings = new PvpBatch(this.geo.ring, glow, 256, 'pvp-pad-rings', true);
    this.arcs = new PvpBatch(this.geo.arc, arc, ARCS, 'pvp-pad-timers', false);
    for (const kind of PVP_WEAPON_SHAPES) {
      const g = buildWeaponShapeGeometry(kind);
      this.weaponGeo.push(g);
      this.guns.push(new PvpBatch(g, gun, 96, `pvp-pad-${kind}`, false));
    }
    this.pills = new PvpBatch(this.geo.capsule, pill, 96, 'pvp-capsules', true);
    this.chevrons = new PvpBatch(this.geo.chevron, light, 96, 'pvp-jump-chevrons', true);
    this.beams = new PvpBatch(this.geo.beam, light, MAX_ORBITALS + MAX_DROPPED, 'pvp-beams', true);
    this.pods = new PvpBatch(this.geo.pod, steel, MAX_ORBITALS, 'pvp-drop-pods', false);
    this.petals = new PvpBatch(this.geo.petal, steel, MAX_ORBITALS * 3, 'pvp-drop-pod-petals', false);
    this.walls = new PvpBatch(this.geo.wall, wall, 32, 'pvp-zone-walls', true);
    this.poles = new PvpBatch(this.geo.pole, steel, 4, 'pvp-flag-poles', false);
    this.cloths = new PvpBatch(this.geo.cloth, cloth, 4, 'pvp-flag-cloths', true);
    for (const b of [this.bases, this.rings, this.arcs, ...this.guns, this.pills, this.chevrons, this.beams, this.pods, this.petals, this.walls, this.poles, this.cloths]) {
      this.root.add(b.mesh);
    }
    this.rings.mesh.renderOrder = 2;
    this.arcs.mesh.renderOrder = 3;
    scene.add(this.root);
    this.setLayout(options.layout ?? null);
  }

  /** The map changed: every pad of the new one, all of them ready until the server says otherwise. */
  setLayout(layout: PvpMapLayout | null): void {
    this.layout = layout;
    this.pads.length = 0;
    this.capsules.length = 0;
    this.orbitals.clear();
    this.dropped.clear();
    this.objectives.length = 0;
    this.padRearm.clear();
    this.jumpPads = layout?.jumpPads ? [...layout.jumpPads] : [];
    this.basesDirty = true;
    if (!layout) return;
    layout.weaponPickups.forEach((def, id) => {
      if (def.tier === 3) {
        // A pod has no pad of its own: it waits in orbit until the server announces it.
        this.orbitals.set(id, { id, pos: [def.pos[0], def.pos[1], def.pos[2]], state: 'respawning', phase: 'idle', weapon: def.weapon === 'random' ? null : def.weapon, timerMs: 0, impactT: 0, open: 0, askIn: 0 });
        return;
      }
      this.pads.push({ id, def, tier: def.tier, state: 'ready', weapon: def.weapon === 'random' ? null : def.weapon, timerMs: 0, totalMs: 0, askIn: 0 });
    });
    layout.capsules.forEach((def, id) => {
      // Only what PVP has. A layout that names a time-warp capsule gets no pad for it.
      if (!Object.hasOwn(PVP_CAPSULES, def.kind)) return;
      this.capsules.push({ id, kind: def.kind, pos: def.pos, state: 'ready', timerMs: 0, totalMs: 0, askIn: 0 });
    });
  }

  // ---- the server's word ----

  /** `S2C_PICKUP_STATE`. A message carries the pickups that changed, or all of them; either is read the same way. */
  applyPickupState(states: readonly PvpPickupState[]): void {
    for (const s of states) {
      if (s.kind === 'weapon') {
        const pad = this.pads.find(p => p.id === s.id);
        if (pad) {
          if (s.state !== pad.state || s.timerMs > pad.timerMs) pad.totalMs = s.timerMs;
          pad.state = s.state;
          pad.weapon = s.weapon ?? pad.weapon;
          pad.timerMs = s.timerMs;
        } else if (this.layout?.weaponPickups[s.id]?.tier === 3) {
          // A server that reports its pod pads as weapon pads: the same pod.
          this.orbital(s);
        }
      } else if (s.kind === 'capsule') {
        const cap = this.capsules.find(c => c.id === s.id);
        if (!cap) continue;
        if (s.state !== cap.state || s.timerMs > cap.timerMs) cap.totalMs = s.timerMs;
        cap.state = s.state;
        cap.timerMs = s.timerMs;
        if (s.capsule && Object.hasOwn(PVP_CAPSULES, s.capsule)) cap.kind = s.capsule;
      } else if (s.kind === 'orbital') {
        this.orbital(s);
      } else {
        if (s.state === 'gone' || s.timerMs <= 0) {
          this.dropped.delete(s.id);
          continue;
        }
        const d = this.dropped.get(s.id);
        if (d) {
          d.pos[0] = s.pos[0]; d.pos[1] = s.pos[1]; d.pos[2] = s.pos[2];
          d.weapon = s.weapon; d.ammo = s.ammo; d.timerMs = s.timerMs;
        } else if (this.dropped.size < MAX_DROPPED) {
          this.dropped.set(s.id, { id: s.id, pos: [s.pos[0], s.pos[1], s.pos[2]], weapon: s.weapon, ammo: s.ammo, timerMs: s.timerMs, askIn: 0 });
        }
      }
    }
  }

  private orbital(s: PvpPickupState): void {
    let o = this.orbitals.get(s.id);
    if (!o) {
      if (this.orbitals.size >= MAX_ORBITALS) return;
      o = { id: s.id, pos: [s.pos[0], s.pos[1], s.pos[2]], state: 'respawning', phase: 'idle', weapon: null, timerMs: 0, impactT: 0, open: 0, askIn: 0 };
      this.orbitals.set(s.id, o);
    }
    const was = o.state;
    // The wire carries where this pod lands; (0, 0, 0) is a server that left it to the layout.
    if (s.pos[0] !== 0 || s.pos[1] !== 0 || s.pos[2] !== 0) { o.pos[0] = s.pos[0]; o.pos[1] = s.pos[1]; o.pos[2] = s.pos[2]; }
    o.state = s.state;
    o.weapon = s.weapon ?? o.weapon;
    o.timerMs = s.timerMs;
    if (s.state === 'telegraph' && was !== 'telegraph') {
      o.phase = 'beacon';
      o.open = 0;
      this.options.onOrbitalInbound?.(o);
    } else if (s.state === 'ready' && was !== 'ready') {
      this.land(o, was === 'telegraph');
    } else if (s.state === 'gone') {
      o.phase = 'gone';
    } else if (s.state === 'respawning') {
      o.phase = 'idle';
      o.open = 0;
    }
  }

  private land(o: PvpOrbitalView, seenComing: boolean): void {
    o.state = 'ready';
    o.timerMs = 0;
    // A pod that was already down when this client joined is simply there, open.
    o.phase = seenComing ? 'impact' : 'open';
    o.impactT = 0;
    o.open = seenComing ? 0 : 1;
    if (seenComing) this.options.onOrbitalImpact?.(o, this.impactAt.set(o.pos[0], o.pos[1], o.pos[2]));
  }

  /** `S2C_OBJECTIVE_STATE`: the whole list, each time. */
  applyObjectiveState(objectives: readonly PvpObjectiveState[]): void {
    this.objectives.length = 0;
    const layout = this.layout;
    for (const o of objectives) {
      let radius = 5, height = 4;
      if (o.kind === 'control_point' || o.kind === 'hill') {
        const cp = layout?.controlPoints?.[o.id];
        radius = cp?.radius ?? 5;
        height = cp?.height ?? 4;
      } else if (o.kind === 'bomb_site') {
        radius = layout?.bombSites?.[o.id]?.radius ?? 4;
        height = 3;
      } else {
        radius = 1.6;
        height = 0;
      }
      this.objectives.push({ ...o, pos: [o.pos[0], o.pos[1], o.pos[2]], radius, height });
    }
  }

  // ---- reading it back ----

  /** Every Tier 3 pod and where it is in its cycle. `secondsLeft` is the warning still to run. */
  orbitalBeacons(): { id: number; phase: PvpOrbitalPhase; active: boolean; secondsLeft: number; weapon: WeaponId | null }[] {
    return [...this.orbitals.values()].map(o => ({
      id: o.id, phase: o.phase, active: o.phase === 'beacon' || o.phase === 'falling', secondsLeft: o.state === 'telegraph' ? o.timerMs / 1000 : 0, weapon: o.weapon,
    }));
  }

  /** The kinds of capsule on this map. Never a time warp. */
  capsuleKinds(): PvpCapsuleKind[] {
    return [...new Set(this.capsules.map(c => c.kind))];
  }

  /** The HUD's list: Tier 2 pads and Tier 3 pods, soonest first, the ones that are up on top. */
  hudRows(): PvpPickupHudRow[] {
    const rows: PvpPickupHudRow[] = [];
    for (const p of this.pads) {
      if (p.tier < 2) continue;
      rows.push({ tier: p.tier, name: p.weapon ? WEAPONS[p.weapon].name : PVP_PICKUP_TIERS[p.tier].name, seconds: p.state === 'ready' ? 0 : p.timerMs / 1000, ready: p.state === 'ready', inbound: false });
    }
    for (const o of this.orbitals.values()) {
      if (o.state === 'gone') continue;
      rows.push({ tier: 3, name: o.weapon ? WEAPONS[o.weapon].name : 'Orbital Drop', seconds: o.state === 'ready' ? 0 : o.timerMs / 1000, ready: o.state === 'ready', inbound: o.state === 'telegraph' });
    }
    return rows.sort((a, b) => a.seconds - b.seconds || b.tier - a.tier);
  }

  /** The pod that is on its way, if one is: for the banner. */
  inboundDrop(): PvpOrbitalView | null {
    for (const o of this.orbitals.values()) if (o.state === 'telegraph') return o;
    return null;
  }

  // ---- the frame ----

  /**
   * Counts the timers down, draws everything, and checks what the local player is standing on. `dt` seconds. Pass `local`
   * null while there is no body to stand on anything (dead, spectating, in a vehicle).
   */
  update(dt: number, local: PvpPickupLocal | null = null): void {
    if (this.disposed) return;
    this.time += dt;
    const ms = dt * 1000;
    const t = this.time;
    const you = local && local.alive ? local.pos : null;
    if (this.basesDirty) this.layBases();

    this.rings.begin();
    this.arcs.begin();
    this.pills.begin();
    this.chevrons.begin();
    this.beams.begin();
    this.pods.begin();
    this.petals.begin();
    this.walls.begin();
    this.poles.begin();
    this.cloths.begin();
    for (const g of this.guns) g.begin();

    // Tier 1 and 2 pads: the ring in the tier's colour, the gun turning over it, or the wait as a filling ring.
    for (const pad of this.pads) {
      if (pad.state !== 'ready') pad.timerMs = Math.max(0, pad.timerMs - ms);
      const [x, y, z] = pad.def.pos;
      const color = PVP_TIER_COLOR[pad.tier];
      const ready = pad.state === 'ready';
      this.rings.add(x, y + 0.1, z, IDENTITY_Q, 0.74, 1, 0.74, color, ready ? 0.8 + 0.2 * Math.sin(t * 3 + pad.id) : 0.18);
      if (ready) {
        this.gun(pad.weapon, x, y + 0.95 + Math.sin(t * 1.7 + pad.id) * 0.07, z, t * 1.3 + pad.id, 1.25);
        if (you && this.near(you, x, y, z, PAD_REACH_M) && this.due(pad, dt)) this.options.onPickupRequest?.('weapon', pad.id, pad.weapon);
      } else {
        this.arc(x, y + 0.12, z, 1, pad.totalMs > 0 ? 1 - pad.timerMs / pad.totalMs : 0, color);
      }
    }

    // Capsules: a pill in its own colour over a ring of the same.
    for (const cap of this.capsules) {
      if (cap.state !== 'ready') cap.timerMs = Math.max(0, cap.timerMs - ms);
      const [x, y, z] = cap.pos;
      const color = PVP_CAPSULE_COLOR[cap.kind];
      const ready = cap.state === 'ready';
      this.rings.add(x, y + 0.08, z, IDENTITY_Q, 0.5, 1, 0.5, color, ready ? 0.9 : 0.16);
      if (ready) {
        _q.setFromEuler(_e.set(0.35, t * 1.6 + cap.id, 0));
        this.pills.add(x, y + 0.75 + Math.sin(t * 2.1 + cap.id) * 0.06, z, _q, 1.15, 1.15, 1.15, color, 1);
        if (you && this.near(you, x, y, z, PAD_REACH_M * 0.8) && this.due(cap, dt)) this.options.onPickupRequest?.('capsule', cap.id, null);
      } else {
        this.arc(x, y + 0.1, z, 0.68, cap.totalMs > 0 ? 1 - cap.timerMs / cap.totalMs : 0, color);
      }
    }

    // The Tier 3 pod: a beacon to the sky and a ring counting down, the pod coming in, the blast, then the open pod.
    for (const o of this.orbitals.values()) {
      const [x, y, z] = o.pos;
      const ember = PVP_TIER_COLOR[3];
      if (o.state === 'telegraph') {
        o.timerMs = Math.max(0, o.timerMs - ms);
        o.phase = o.timerMs <= POD_FALL_MS ? 'falling' : 'beacon';
        const left = o.timerMs / TELEGRAPH_MS;
        // The beacon: an amber column that tightens and brightens as the pod nears.
        const pulse = 0.65 + 0.35 * Math.sin(t * (6 + (1 - left) * 14));
        const r = 0.1 + 0.12 * left;
        this.beams.add(x, y, z, IDENTITY_Q, r, POD_FALL_FROM_M, r, 0xffa033, pulse);
        this.beams.add(x, y, z, IDENTITY_Q, r * 3.2, POD_FALL_FROM_M, r * 3.2, ember, pulse * 0.22);
        this.rings.add(x, y + 0.06, z, IDENTITY_Q, 3.2, 1, 3.2, ember, 0.9);
        this.rings.add(x, y + 0.06, z, IDENTITY_Q, 0.6 + 2.6 * left, 1, 0.6 + 2.6 * left, 0xffa033, pulse);
        this.arc(x, y + 0.08, z, 3.6, 1 - left, ember);
        if (o.phase === 'falling') {
          const k = o.timerMs / POD_FALL_MS;
          this.pod(o, x, y + k * k * POD_FALL_FROM_M, z, 0);
          this.beams.add(x, y + k * k * POD_FALL_FROM_M + 1.1, z, IDENTITY_Q, 0.5, 26 * k + 2, 0.5, ember, 0.8);
        }
        // The server's 'ready' may be a moment late: the pod does not hang in the air waiting for it.
        continue;
      }
      if (o.state !== 'ready') {
        if (o.state === 'respawning') {
          o.timerMs = Math.max(0, o.timerMs - ms);
          this.rings.add(x, y + 0.05, z, IDENTITY_Q, 3.2, 1, 3.2, ember, 0.12);
        }
        continue;
      }
      if (o.phase === 'impact') {
        o.impactT += dt;
        const k = Math.min(1, o.impactT / IMPACT_SEC);
        this.rings.add(x, y + 0.2, z, IDENTITY_Q, 1 + k * 9, 1, 1 + k * 9, 0xffc27a, (1 - k) * 1.6);
        this.rings.add(x, y + 0.5, z, IDENTITY_Q, 0.6 + k * 5, 1, 0.6 + k * 5, ember, (1 - k) * 1.2);
        if (k >= 1) o.phase = 'open';
      }
      if (o.phase === 'open' || o.phase === 'impact') o.open = Math.min(1, o.open + dt / 0.5);
      this.pod(o, x, y, z, o.open);
      this.rings.add(x, y + 0.06, z, IDENTITY_Q, 1.5, 1, 1.5, ember, 0.8 + 0.2 * Math.sin(t * 4));
      if (o.open > 0.6) this.gun(o.weapon, x, y + 1.75 + Math.sin(t * 1.5) * 0.08, z, t * 1.1, 1.5);
      if (you && o.open >= 1 && this.near(you, x, y, z, POD_REACH_M) && this.due(o, dt)) this.options.onPickupRequest?.('orbital', o.id, o.weapon);
    }

    // What the dead dropped: lying on its side under a thin beam for as long as it stays.
    for (const d of this.dropped.values()) {
      d.timerMs -= ms;
      if (d.timerMs <= 0) {
        this.dropped.delete(d.id);
        continue;
      }
      const [x, y, z] = d.pos;
      const fade = Math.min(1, d.timerMs / 3000);
      this.gun(d.weapon, x, y + 0.14, z, d.id * 1.9, 1, Math.PI / 2);
      this.beams.add(x, y, z, IDENTITY_Q, 0.05, 7, 0.05, PVP_TIER_COLOR[2], 0.7 * fade);
      this.rings.add(x, y + 0.04, z, IDENTITY_Q, 0.45, 1, 0.45, PVP_TIER_COLOR[2], 0.6 * fade);
      if (you && this.near(you, x, y, z, DROP_REACH_M) && this.due(d, dt)) this.options.onPickupRequest?.('dropped', d.id, d.weapon, d.ammo);
    }

    // Jump pads: three chevrons climbing the way the pad throws.
    for (const pad of this.jumpPads) {
      const [x, y, z] = pad.pos;
      _dir.set(pad.velocity[0], pad.velocity[1], pad.velocity[2]);
      const speed = _dir.length() || 1;
      _dir.multiplyScalar(1 / speed);
      _q2.setFromUnitVectors(_up, _dir);
      this.rings.add(x, y + 0.08, z, IDENTITY_Q, pad.radius * 0.92, 1, pad.radius * 0.92, 0xffa033, 0.7);
      for (let i = 0; i < 3; i++) {
        const k = (t * 1.1 + i / 3) % 1;
        const rise = 0.25 + k * 2.6;
        const w = pad.radius * 0.55 * (1 - k * 0.35);
        this.chevrons.add(x + _dir.x * rise, y + _dir.y * rise, z + _dir.z * rise, _q2, w, 1, w, 0xffa033, Math.sin(k * Math.PI) * 0.9);
      }
      const key = pad.id;
      const rearm = Math.max(0, (this.padRearm.get(key) ?? 0) - dt);
      this.padRearm.set(key, rearm);
      if (you && rearm <= 0 && Math.hypot(you.x - x, you.z - z) <= pad.radius && you.y - y > -0.6 && you.y - y < 1.4) {
        this.padRearm.set(key, JUMP_PAD_REARM_SEC);
        this.options.onJumpPad?.(pad, this.launch.set(pad.velocity[0], pad.velocity[1], pad.velocity[2]));
      }
    }

    // Objectives: a ring on the ground and a wall of light in the owner's colour; a flag where the flag is.
    for (const o of this.objectives) {
      const [x, y, z] = o.pos;
      const owner = PVP_OBJECTIVE_COLOR[o.owner];
      if (o.kind === 'flag') {
        this.poles.add(x, y, z, IDENTITY_Q, 1, 1, 1);
        _q.setFromEuler(_e.set(0, t * 0.9 + o.id * 2, Math.sin(t * 3 + o.id) * 0.05));
        this.cloths.add(x, y, z, _q, 1, 1, 1, owner, 1);
        this.rings.add(x, y + 0.06, z, IDENTITY_Q, o.radius, 1, o.radius, owner, o.timerMs > 0 ? 0.5 + 0.5 * Math.sin(t * 8) : 0.9);
        this.beams.add(x, y + 2.6, z, IDENTITY_Q, 0.06, 22, 0.06, owner, 0.55);
        continue;
      }
      const blink = o.contested ? 0.55 + 0.45 * Math.sin(t * 10) : 1;
      const dim = o.locked ? 0.25 : 1;
      this.rings.add(x, y + 0.06, z, IDENTITY_Q, o.radius, 1, o.radius, o.contested ? 0xffffff : owner, blink * dim);
      this.walls.add(x, y, z, IDENTITY_Q, o.radius, o.height, o.radius, owner, dim * (0.7 + 0.3 * blink));
      if (o.kind === 'bomb_site') {
        // A second ring marks a bomb site apart from a capture zone; a planted bomb counts down in ember.
        this.rings.add(x, y + 0.06, z, IDENTITY_Q, o.radius * 0.72, 1, o.radius * 0.72, owner, 0.55);
        if (o.owner !== 0 && o.timerMs > 0) this.rings.add(x, y + 0.3, z, IDENTITY_Q, 0.5, 1, 0.5, PVP_TIER_COLOR[3], 0.6 + 0.4 * Math.sin(t * (4 + 30000 / (o.timerMs + 2000))));
      }
      if (o.progress > 0 && o.progress < 1) this.arc(x, y + 0.1, z, o.radius * 1.12, o.progress, PVP_OBJECTIVE_COLOR[o.capturer]);
    }

    this.rings.end();
    this.arcs.end();
    if (this.arcs.count) this.arcFrac.needsUpdate = this.arcTint.needsUpdate = true;
    this.pills.end();
    this.chevrons.end();
    this.beams.end();
    this.pods.end();
    this.petals.end();
    this.walls.end();
    this.poles.end();
    this.cloths.end();
    for (const g of this.guns) g.end();
  }

  /** The pads' steel never moves: laid once a map. */
  private layBases(): void {
    this.basesDirty = false;
    const b = this.bases;
    b.begin();
    for (const pad of this.pads) b.add(pad.def.pos[0], pad.def.pos[1], pad.def.pos[2], IDENTITY_Q, 1, 1, 1);
    for (const cap of this.capsules) b.add(cap.pos[0], cap.pos[1], cap.pos[2], IDENTITY_Q, 0.66, 0.9, 0.66);
    for (const pad of this.jumpPads) b.add(pad.pos[0], pad.pos[1], pad.pos[2], IDENTITY_Q, pad.radius, 1.2, pad.radius);
    b.end();
  }

  private near(you: { x: number; y: number; z: number }, x: number, y: number, z: number, reach: number): boolean {
    const dy = you.y - y;
    return dy > -1 && dy < PAD_REACH_Y && Math.hypot(you.x - x, you.z - z) <= reach;
  }

  /** One request every `REQUEST_EVERY_SEC` while standing on a thing: the server may say no, and the player may wait. */
  private due(view: { askIn: number }, dt: number): boolean {
    view.askIn -= dt;
    if (view.askIn > 0) return false;
    view.askIn = REQUEST_EVERY_SEC;
    return true;
  }

  private arc(x: number, y: number, z: number, scale: number, frac: number, color: number): void {
    const i = this.arcs.add(x, y, z, IDENTITY_Q, scale, 1, scale);
    if (i < 0) return;
    this.arcFrac.setX(i, Math.min(1, Math.max(0, frac)));
    _c.set(color);
    this.arcTint.setXYZ(i, _c.r, _c.g, _c.b);
  }

  private gun(weapon: WeaponId | null, x: number, y: number, z: number, turn: number, scale: number, lay = 0): void {
    const batch = this.guns[PVP_WEAPON_SHAPES.indexOf(weaponShapeOf(weapon ?? 'rocket'))];
    _q.setFromEuler(_e.set(0, turn, lay, 'YXZ'));
    batch.add(x, y, z, _q, scale, scale, scale);
  }

  private pod(o: PvpOrbitalView, x: number, y: number, z: number, open: number): void {
    this.pods.add(x, y, z, IDENTITY_Q, 1, 1, 1);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + o.id;
      // Shut, the petals lean in to a point; open, they lie out flat.
      _q.setFromEuler(_e.set(-0.5 + open * 1.9, a, 0, 'YXZ'));
      this.petals.add(x + Math.sin(a) * 0.5, y + 1.16, z + Math.cos(a) * 0.5, _q, 1, 1, 1);
    }
  }

  /** What the frame costs. */
  stats(): { drawCalls: number; materials: number; instances: number } {
    let draws = 0, instances = 0;
    for (const o of this.root.children) {
      const mesh = o as THREE.InstancedMesh;
      if (mesh.visible) { draws++; instances += mesh.count; }
    }
    return { drawCalls: draws, materials: this.materials.length, instances };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.scene.remove(this.root);
    for (const g of Object.values(this.geo)) g.dispose();
    for (const g of this.weaponGeo) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const o of this.root.children) (o as THREE.InstancedMesh).dispose?.();
  }
}

/** How long a dropped weapon lies, milliseconds: what a server sends as its first `timerMs`. */
export const PVP_DROPPED_MS = PVP_VITALS.droppedWeaponSec * 1000;
