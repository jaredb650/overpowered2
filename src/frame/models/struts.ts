/** Planted mechanical legs shared by the biped, climbing and flight rigs. */
import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../core/math';
import type { ModelBuilder, ModelMaterials } from '../../progression/modelkit';
import { FRAME } from '../data';
import { KICK_LIFT } from '../strike';
import { bearing, grille, shell } from './armor';
import {
  ACROSS, AMBER, BRASS, DARK, GUNMETAL, IRON, OBSIDIAN, PLATE, STEEL,
  frameBuilder, prism, type FramePalette, type LegsVisual,
} from './shared';

type Rig = 'walker' | 'spider' | 'aeroQuad' | 'hound';

function saddle(b: ModelBuilder, y: number, quad: boolean): void {
  b.cyl(1.02, 0.9, 0.34, 12, IRON, { at: [0, y - 0.08, 0] });
  b.cyl(1.05, 1.05, 0.08, 12, STEEL, { at: [0, y - 0.15, 0] });
  shell(b, OBSIDIAN, [[-1.17, 0.76, 0.54, -0.53], [-0.55, 1.75, 0.93, -0.48],
    [0.79, 1.91, 0.8, -0.45], [1.16, 1.12, 0.48, -0.41]], { at: [0, y, 0] });
  grille(b, 0, y - 0.51, -1.19, 0.56, 0.32);
  for (const s of [-1, 1]) {
    const z = quad ? 0.94 : 0;
    for (const dz of quad ? [-z, z] : [0]) {
      const rot = [0, -s * (dz > 0 ? 2.31 : 0.82), 0] as const;
      shell(b, GUNMETAL, [[-0.96, 0.86, 0.6, -0.23], [-0.44, 1.04, 0.87, -0.08], [0.73, 0.78, 0.7, 0.1]],
        { at: [s * 0.82, y - 0.55, dz * 0.58], rot });
      b.cyl(0.31, 0.27, 0.79, 10, IRON, { at: [s * (quad ? 1.26 : 1), y - 0.72, dz] });
    }
    shell(b, PLATE, [[-1.19, 0.38, 0.58, -0.54], [-0.79, 0.62, 0.77, -0.46], [-0.46, 0.43, 0.4, -0.32]],
      { at: [s * 0.68, y, 0], rot: [0, -s * 0.2, -s * 0.22] });
  }
}

// Both links run along -Y with their leading plate on -Z. The hinge axle is local X.
function upper(b: ModelBuilder, length: number, aero: boolean): void {
  bearing(b, 0, 0, 0, 0.33, 0.83);
  b.box(0.55, length, 0.57, IRON, { at: [0, -length / 2, 0] });
  shell(b, OBSIDIAN, [[-0.52, 0.48, length * 0.72, -0.12], [-0.18, 0.94, length * 0.87],
    [0.34, 0.79, length * 0.62, 0.13]], { at: [0, -length * 0.48, 0] });
  for (const s of [-1, 1]) {
    b.cyl(0.075, 0.075, length * 0.93, 8, STEEL, { at: [s * 0.32, -length * 0.5, 0.32] });
    b.cyl(0.11, 0.11, length * 0.39, 8, GUNMETAL, { at: [s * 0.32, -length * 0.26, 0.32] });
    b.solid(prism([[-0.24, -0.39], [0.22, -0.58], [0.46, 0.16], [0.16, 0.5], [-0.26, 0.34]], 0.12, 0.024),
      PLATE, { at: [s * 0.42, -length * 0.43, -0.04], rot: ACROSS });
  }
  if (aero) {
    b.solid(prism([[0.22, -0.65], [0.76, 0.01], [0.98, 0.94], [0.42, 0.59]], 0.15, 0.022),
      PLATE, { at: [0, -length * 0.46, 0], rot: ACROSS });
  }
  grille(b, 0, -length * 0.56, -0.53, 0.38, 0.45);
}

function lower(b: ModelBuilder, length: number, aero: boolean, hound: boolean): void {
  bearing(b, 0, 0, 0, 0.39, 0.97);
  const mid = -length * 0.47;
  shell(b, IRON, [[-0.38, 0.44, length * 0.76, 0.15], [-0.09, 0.68, length], [0.28, 0.5, length * 0.82]],
    { at: [0, mid, 0] });
  // Overlapping outer bearing covers leave the ends of the axle free to turn.
  for (const s of [-1, 1]) {
    const at = [s * 0.49, -0.27, -0.11] as const;
    b.solid(prism([[-0.39, 0.09], [-0.18, 0.16], [0.2, 0.12], [0.53, 0.44], [0.39, -0.36],
      [-0.14, -0.47]], 0.16, 0.021), OBSIDIAN, { at, rot: ACROSS });
    for (let i = 0; i < 3; i++) b.box(0.044, 0.052, 0.31, i ? IRON : STEEL,
      { at: [s * 0.577, -0.35 - i * 0.092, -0.18], rot: [-0.14, 0, 0] });
  }
  // Floating knee cap, split greaves, and a stepped actuator sleeve behind the ankle.
  shell(b, PLATE, [[-0.85, 0.44, 0.42, 0.04], [-0.55, 0.83, 1.01, 0.03], [-0.13, 0.94, 0.82, -0.04]],
    { rot: [0.16, 0, 0] });
  grille(b, 0, 0.16, -0.86, 0.33, 0.21, 3);
  b.box(0.33, 0.046, 0.08, BRASS, { at: [0, -0.04, -0.85] });
  shell(b, OBSIDIAN, [[-0.67, 0.29, 0.57, 0.16], [-0.4, 0.71, 1.17], [0.14, 0.76, 0.95, 0.14]],
    { at: [0, mid - 0.09, 0] });
  for (const s of [-1, 1]) {
    const at = [s * 0.33, mid, 0.09] as const;
    b.solid(prism([[-0.34, 0.67], [0.36, 0.5], [0.56, 0.12], [0.26, -0.73], [-0.19, -0.35]], 0.18, 0.035),
      GUNMETAL, { at, rot: ACROSS });
    b.box(0.032, 0.34, 0.056, BRASS, { at: [s * 0.43, mid + 0.18, -0.04], rot: [0.31, 0, 0] });
    b.cyl(0.075, 0.075, length * 0.86, 8, STEEL, { at: [s * 0.24, mid, 0.37] });
    b.cyl(0.127, 0.12, length * 0.47, 8, IRON, { at: [s * 0.24, -length * 0.34, 0.37] });
    b.cyl(0.133, 0.133, 0.09, 8, BRASS, { at: [s * 0.24, -length * 0.57, 0.37] });
  }
  if (aero || hound) {
    shell(b, PLATE, [[0.21, 0.58, 0.79], [0.64, 0.42, 0.74, 0.28], [1.18, 0.18, 0.23, 0.72]],
      { at: [0, mid, 0] });
  }
  b.cyl(0.29, 0.19, 0.55, 10, STEEL, { at: [0, -length + 0.29, 0] });
  bearing(b, 0, -length, 0, 0.25, 0.63);
}

function skid(b: ModelBuilder, aero: boolean): void {
  shell(b, IRON, [[-0.69, 0.72, 0.19, -0.18], [-0.22, 0.92, 0.49, -0.08],
    [0.36, 0.83, 0.42, -0.11], [0.68, 0.48, 0.23, -0.2]]);
  for (const s of [-1, 1]) {
    const rot = [0, -0.12 * s, 0] as const;
    shell(b, PLATE, [[-1.05, 0.28, 0.1, -0.25], [-0.48, 0.43, 0.39, -0.1], [0.02, 0.34, 0.23, -0.09]],
      { at: [0.22 * s, 0, 0], rot });
    b.box(0.32, 0.1, 0.96, DARK, { at: [0.28 * s, -0.31, -0.51], rot });
  }
  shell(b, GUNMETAL, [[-0.81, 0.35, 0.09, -0.08], [-0.37, 0.64, 0.3, 0.083], [-0.12, 0.53, 0.2, 0.12]]);
  b.box(0.62, 0.1, 0.59, DARK, { at: [0, -0.31, 0.36] });
  if (aero) {
    b.cyl(0.29, 0.37, 0.32, 10, GUNMETAL, { at: [0, -0.07, 0.7] });
    b.glow(new THREE.CylinderGeometry(0.26, 0.29, 0.06, 10), AMBER, 3, { at: [0, -0.24, 0.7] });
  }
}

const vertical = new THREE.Vector3(0, 1, 0);
const axis = new THREE.Vector3(), bend = new THREE.Vector3(), hinge = new THREE.Vector3();
const up = new THREE.Vector3(), back = new THREE.Vector3(), basis = new THREE.Matrix4();
function orient(link: THREE.Group, end: THREE.Vector3, length: number): void {
  up.subVectors(link.position, end);
  link.scale.y = up.length() / length;
  up.normalize();
  back.crossVectors(hinge, up);
  link.quaternion.setFromRotationMatrix(basis.makeBasis(hinge, up, back));
}

/** Solve the two fixed links about a radial knee pole. Only the damper extends beyond nominal reach. */
function solve(thigh: THREE.Group, shin: THREE.Group, foot: THREE.Group, a: number, b: number, dx: number, dz: number): void {
  axis.subVectors(foot.position, thigh.position);
  const d = Math.max(0.001, axis.length());
  axis.normalize();
  bend.set(dx, 0.32, dz);
  hinge.crossVectors(bend, axis).normalize();
  bend.crossVectors(axis, hinge);
  hinge.negate();
  const along = clamp((a * a - b * b + d * d) / (2 * d), -a + 0.01, a - 0.01);
  shin.position.copy(thigh.position).addScaledVector(axis, along).addScaledVector(bend, Math.sqrt(a * a - along * along));
  orient(thigh, shin.position, a);
  orient(shin, foot.position, b);
}

export function buildStruts(materials: ModelMaterials, hipsY: number, palette: FramePalette | undefined, rig: Rig): LegsVisual {
  const group = new THREE.Group();
  group.name = 'frame.legs.' + rig;
  const aero = rig === 'aeroQuad', quad = aero || rig === 'spider', hound = rig === 'hound';
  const a = quad ? 1.44 : 1.65, b = quad ? 1.94 : 2.08;
  function part(build: (m: ModelBuilder) => void) {
    const m = frameBuilder(palette);
    build(m);
    const g = materials.group(m);
    group.add(g);
    return g;
  }
  const hub = part(m => saddle(m, hipsY, quad));
  const legs: { thigh: THREE.Group; shin: THREE.Group; foot: THREE.Group; s: number; f: number }[] = [];
  for (const s of [-1, 1]) for (const f of quad ? [-1, 1] : [-1]) {
    const thigh = part(m => upper(m, a, aero));
    const shin = part(m => lower(m, b, aero, hound));
    const foot = part(m => skid(m, aero));
    foot.name = 'skid.' + (s < 0 ? 'L' : 'R') + (f < 0 ? 'F' : 'B');
    if (aero || hound) {
      thigh.scale.x = shin.scale.x = foot.scale.x = 0.78;
      thigh.scale.z = shin.scale.z = 0.85;
    }
    legs.push({ thigh, shin, foot, s, f });
  }
  return articulate(group, hub, legs, hipsY, rig, a, b);
}

interface Linkage {
  thigh: THREE.Group;
  shin: THREE.Group;
  foot: THREE.Group;
  s: number;
  f: number;
}

/** Adapt the offset knee and ankle of the bespoke leg meshes to the solver's local -Y links. */
export function buildPistonLegs(
  materials: ModelMaterials, hipsY: number, palette: FramePalette | undefined, rig: 'heavy' | 'sprinter',
  hipDrop: number, kneeY: number, kneeZ: number, ankleZ: number,
  pelvis: (m: ModelBuilder, y: number) => void, upper: (m: ModelBuilder, side: number) => void,
  lower: (m: ModelBuilder, side: number, y: number) => void, pad: (m: ModelBuilder) => void,
): LegsVisual {
  const group = new THREE.Group();
  group.name = 'frame.legs.' + rig;
  const hubMesh = frameBuilder(palette);
  pelvis(hubMesh, hipsY);
  const hub = materials.group(hubMesh);
  group.add(hub);
  const footY = -(hipsY - hipDrop + kneeY);
  const ankleY = footY + 0.36;
  const legs: Linkage[] = [];
  for (const s of [-1, 1]) {
    const link = (build: (m: ModelBuilder) => void, angle: number) => {
      const joint = new THREE.Group();
      const b = frameBuilder(palette);
      build(b);
      const mesh = materials.group(b);
      mesh.rotation.x = angle;
      joint.add(mesh);
      group.add(joint);
      return joint;
    };
    const thigh = link(m => upper(m, s), Math.atan2(kneeZ, -kneeY));
    const shin = link(m => lower(m, s, footY), Math.atan2(ankleZ, -ankleY));
    const foot = link(pad, 0);
    foot.name = s < 0 ? 'skid.LF' : 'skid.RF';
    legs.push({ thigh, shin, foot, s, f: -1 });
  }
  return articulate(group, hub, legs, hipsY, rig, Math.hypot(kneeY, kneeZ), Math.hypot(ankleY, ankleZ), hipDrop);
}

function articulate(group: THREE.Group, hub: THREE.Group, legs: Linkage[], hipsY: number,
  rig: Rig | 'heavy' | 'sprinter', a: number, b: number, hipDrop = 0.48): LegsVisual {
  const aero = rig === 'aeroQuad', quad = aero || rig === 'spider', hound = rig === 'hound';
  const heavy = rig === 'heavy', fast = rig === 'sprinter' || hound;
  const pads = (pair: number) => legs.filter(l => l.s * l.f === pair).map(l => l.foot.position);
  let hover = 0, tuck = 0, sweepTime = 1, lastStride = -1;
  return {
    group,
    pads: [pads(1), pads(-1)],
    sweep() { if (rig === 'spider') sweepTime = 0; },
    pose(stride, walk, sink, kneel, collapse, limp, parked, jetMode, extra) {
      const ease = parked || extra?.air === 0 ? 1 : 1 - Math.exp(-10 * (extra?.dt ?? 1 / 60));
      hover = lerp(hover, aero && extra?.hovering && !parked && !jetMode ? 1 : 0, ease);
      tuck = lerp(tuck, jetMode && !parked ? 1 : 0, ease);
      sweepTime = parked ? 1 : Math.min(1, sweepTime + (extra?.dt ?? 1 / 60) / 0.46);
      // Rapid outward kick and a slower hydraulic return. Keep the saddle facing forward.
      const sweep = sweepTime < 1 ? Math.sin(Math.PI * (1 - sweepTime) ** 2) : 0;
      const w = parked ? 0 : clamp(walk) * (1 - hover) * (1 - tuck) * (1 - sweep);
      const height = clamp(sink, -1.94, 0.36);
      const pose = extra?.strike;
      const knee = pose?.knee ?? 0, boot = pose?.boot ?? 0;
      const brace = pose?.brace ?? 0, widen = pose?.spread ?? 0;
      const jet = extra?.flight ?? tuck;
      const air = (extra?.air ?? 0) * (1 - hover) * (1 - jet);
      const rush = (extra?.rush ?? 0) * (1 - jet);
      const trim = extra?.trim ?? 0;
      const climb = extra?.climb ?? 0, fall = extra?.fall ?? 0, dive = extra?.dive ?? 0;
      const hips = (pose?.hips ?? 0) - (extra?.twist ?? 0) * 0.7;
      const mx = extra?.moveX ?? 0, mz = extra?.moveZ ?? -1;
      const stepX = extra?.stepX ?? 0, stepZ = extra?.stepZ ?? 0, yaw = extra?.stepYaw ?? 0;
      const delta = stride - lastStride;
      // Real chassis motion only. Turntable previews run the same stride in place.
      const plant = w > 0.08 && rush < 0.05 && !sweep && !knee && !boot && !brace && !widen && !pose?.lift && !pose?.turn;
      const lock = plant && lastStride >= 0 && delta >= 0 && delta < 0.25
        && (stepX || stepZ || yaw) && Math.abs(yaw) < 0.3 && Math.hypot(stepX, stepZ) < 1.3;
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      lastStride = plant ? stride : -1;
      hub.position.set(pose?.right ?? 0, height, -(pose?.forward ?? 0));
      hub.rotation.y = hips;
      for (const { thigh, shin, foot, s, f } of legs) {
        // Match the support velocity at both ends of the swing. Break the heel free,
        // drive the knee through and reach beyond the next contact before dropping the pad.
        const u = ((stride * 2 + (s === f ? 0 : 1)) % 2 + 2) % 2;
        const t = Math.max(0, u - 1);
        const k = u - 2 * smoothstep(0, 1, t);
        const bias = limp === s ? 0.54 : 1;
        const travel = (0.5 - k) * Math.min(1, w * 2) * lerp(FRAME.stride.slow, FRAME.stride.full, w) * 0.5 * bias;
        const lift = smoothstep(0, 0.42, t) * (1 - smoothstep(0.48, 1, t)) * w * bias;
        const roll = lift * (heavy ? 0.88 : 1) * lerp(-0.38, 0.26, smoothstep(0.28, 0.72, t));
        const hx = s * (quad ? 1.26 : heavy ? 1.24 : 1);
        const hz = quad ? f * 0.94 : heavy || rig === 'sprinter' ? 0.18 : 0;
        thigh.position.set(hx, hipsY - (quad ? 1.06 : hipDrop), hz).applyAxisAngle(vertical, hips).add(hub.position);
        const spread = quad ? 2.24 + 0.29 * f + 0.33 * kneel + 0.25 * collapse : heavy ? 1.48 : fast ? 1.1 : 1.23;
        // Widen the track on a strafe so the two soles can pass without crossing.
        const track = quad ? 0 : Math.abs(mx) * w * (fast ? 0.74 : 0.67);
        const fx = s * (spread + track + 0.21 * lift + 1.17 * hover + widen);
        const fz = (quad ? f * (1.95 + 0.64 * hover) : s * 0.22) - s * brace;
        // Lead with the outside skid in a sideslip. Reverse the stagger in reverse gear.
        const side = Math.abs(mx);
        const lead = quad ? clamp(f * mz + s * mx, -1, 1) : s * (1 - side + mx);
        const drag = clamp(-lead);
        const skidX = s * (0.29 + 0.49 * side) - 0.24 * mx;
        const skidZ = (quad ? 0.45 * f : 1.42 * s * mz) - 0.32 * mz + s * mx * 0.58;
        const front = quad ? f < 0 : s > 0;
        const fold = air * (1 - dive) * (1 - 0.91 * fall) * (1 - rush);
        const reach = (front ? 1 : -1) * (0.87 * fold + 0.53 * dive);
        const stream = jet * (quad ? 2.38 + hz : 2.35 + s * 0.26);
        const liftY = lift * (fast ? 0.91 : heavy ? 0.52 : 0.7) + hover * 1.55
          + fold * (front ? 1.23 + 0.56 * climb : 0.49) + rush * 0.29 * drag;
        const oldX = foot.position.x, oldZ = foot.position.z, oldYaw = foot.rotation.y;
        foot.position.set(lerp(fx, s * (quad ? 1.95 : 1.16), jet) + (travel + reach) * mx
            + s * (0.26 * air + 0.39 * dive) + rush * skidX,
          0.36 + lerp(liftY, 1.58, jet) + 0.12 * trim * s * (1 - fall) * (1 - rush),
          fz * (1 - jet) + stream + (travel + reach) * mz + rush * skidZ
            + 0.63 * fold * clamp((extra?.speed ?? 0) / 12) + 0.19 * trim * s);
        const toe = -s * (quad ? (f < 0 ? 0.64 : 2.5) : 0.15)
          + (pose?.hips ?? 0) * 0.34 - 0.28 * rush * mx;
        // Resolve the rolling edge around the pad's own axes, including rear-facing quad feet.
        const along = mx * Math.sin(toe) + mz * Math.cos(toe);
        const across = mx * Math.cos(toe) - mz * Math.sin(toe);
        const angle = roll - 0.19 * rush * drag;
        foot.rotation.set(-angle * along - 0.43 * fold - 0.61 * jet, toe, angle * across, knee || boot || pose?.lift ? 'XYZ' : 'YXZ');
        if (lock && u + 1e-8 >= 2 * delta && t < 0.25) {
          // Undo this frame's root transform until toe-off. Release early in swing, or
          // sooner if stopping or changing direction would pull a linkage out of reach.
          const x = oldX * cy - oldZ * sy - stepX;
          const z = oldZ * cy + oldX * sy - stepZ;
          const error = Math.hypot(x - foot.position.x, z - foot.position.z);
          const hold = smoothstep(0.08, 0.36, w) * (1 - smoothstep(0, 0.25, t)) * (1 - smoothstep(0.85, 1.85, error));
          foot.position.x = lerp(foot.position.x, x, hold);
          foot.position.z = lerp(foot.position.z, z, hold);
          foot.rotation.y = lerp(toe, oldYaw - yaw, hold);
        }
        if ((knee || boot) && s > 0 && f < 0) {
          // Extend sideways from the hip. The turning chassis brings the heel through the sight.
          const rest = 1 - knee - boot;
          foot.position.multiplyScalar(rest);
          foot.position.x += (quad ? 2.72 : 2.33) * knee + (a + b + hx - 0.16) * boot;
          foot.position.y += (quad ? 1.63 : 1.94) * knee + (quad ? 2.17 : 2.54) * boot;
          if (extra?.inside) foot.position.y += 0.82 * boot;
          foot.position.z += (quad ? -0.65 : 0.41) * knee - (quad ? 1.29 : 0.71) * boot;
          foot.rotation.x = foot.rotation.x * rest - 0.58 * knee + 0.22 * boot;
          foot.rotation.y = foot.rotation.y * rest - 0.55 * knee - 0.21 * boot;
          foot.rotation.z = 0.34 * knee + 1.21 * boot;
        } else if (pose?.lift) {
          // The support leg folds under the seat. Quad rear pads trail outside the front links.
          const tuck = pose.lift / KICK_LIFT;
          foot.position.x = lerp(foot.position.x, s * (quad ? 1.93 : 1.46), tuck);
          foot.position.y = lerp(foot.position.y, f > 0 ? 1.68 : 1.24, tuck);
          foot.position.z = lerp(foot.position.z, quad ? (f > 0 ? 2.64 : -0.62) : 1.87, tuck);
          foot.rotation.x -= 0.81 * tuck;
        }
        if (sweep > 0) {
          foot.position.multiplyScalar(1 + sweep * 0.18).applyAxisAngle(vertical, sweep * 0.53);
          foot.position.y += sweep * 0.42;
          foot.rotation.y += sweep * 0.53;
        }
        // Limit extension at the damper. A heavy pad stays level as its ram retracts.
        const distance = thigh.position.distanceTo(foot.position);
        if (distance > a + b + 0.14) {
          const dy = thigh.position.y - foot.position.y;
          const span = Math.sqrt(Math.max(0, (a + b + 0.14) ** 2 - dy * dy));
          const scale = Math.min(1, span / Math.max(0.01, Math.hypot(foot.position.x - thigh.position.x, foot.position.z - thigh.position.z)));
          foot.position.x = lerp(thigh.position.x, foot.position.x, scale);
          foot.position.z = lerp(thigh.position.z, foot.position.z, scale);
        }
        solve(thigh, shin, foot, a, b, quad ? s * 0.92 : s * 0.14, quad ? f * 0.64 : hound ? 1 : -1);
      }
    },
  };
}
