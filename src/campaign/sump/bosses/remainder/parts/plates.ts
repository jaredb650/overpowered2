/**
 * The twelve scab plates: tallow armour the column grows while it is fed. Hard, matt, six-sided, about 2.4 by 1.8 m,
 * each built up in three layers like a scute. They stand where the controller counts them (`plateSite`): three rings
 * of four, from the skirt up to the shaft. Plate 0's place is inside intake 1's hopper, so that one lies on the
 * hopper's roof instead.
 */
import * as THREE from 'three';
import { Parts, prism, capsule, tallowMaterials, seeded } from '../../../../../world/kit/tallowKit/core';
import { C, Trash, ease, easeIn, mix, plateSite, polar, sat, yawOut } from './shared';

const GROW = 1.0, SHED = 0.6;

function scute(variant: number): THREE.BufferGeometry {
  const b = new Parts();
  const rng = seeded(40 + variant);
  const ring: [number, number][] = [];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + rng.range(-0.16, 0.16), s = rng.range(0.9, 1.06);
    ring.push([Math.cos(a) * 1.25 * s, Math.sin(a) * 1.0 * s]);
  }
  const outline = (scale: number, dx: number, dy: number): number[] => ring.flatMap(([x, y]) => [x * scale + dx, y * scale + dy]);
  const dx = rng.range(-0.12, 0.12), dy = rng.range(-0.1, 0.1);
  b.matte(prism(outline(1, 0, 0), 0.2, 0.06), C.scab, { smooth: false, boost: 0.6, at: [0, 0, 0.06] });
  b.matte(prism(outline(0.72, dx, dy), 0.13, 0.045), C.scab, { smooth: false, boost: 0.66, at: [0, 0, 0.2] });
  b.matte(prism(outline(0.4, dx * 1.6, dy * 1.6), 0.1, 0.04), C.scab, { smooth: false, boost: 0.7, at: [0, 0, 0.3] });
  // The bead of tallow it set out of, round its edge.
  for (let k = 0; k < 6; k++) {
    const p = ring[k]!, q = ring[(k + 1) % 6]!;
    b.matte(capsule([p[0] * 1.03, p[1] * 1.03, -0.03], [q[0] * 1.03, q[1] * 1.03, -0.03], 0.085, 5, 1), C.tallow, { boost: 0.5 });
  }
  return b.build().geo.get('matte')!;
}

export interface Plates {
  group: THREE.Group;
  /** `plate_0` to `plate_11`. Each one's origin is the plate's middle on the surface, its +Z out of it. */
  sockets: THREE.Object3D[];
  /** How many stand. */
  readonly count: number;
  /** Stands the first `n` and drops the rest, at once. */
  setCount(n: number): void;
  /** What the controller says stands. A plate in the middle of growing or falling is left to finish. */
  setMask(mask: readonly boolean[]): void;
  grow(i: number): void;
  shed(i: number): void;
  update(dt: number): void;
}

export function buildPlates(trash: Trash): Plates {
  const group = new THREE.Group();
  group.name = 'remainder:plates';
  // One scute for all twelve, drawn in one call. Each is turned a different way round, so no two read the same.
  const all = new THREE.InstancedMesh(trash.add(scute(1)), tallowMaterials().matte, 12);
  all.name = 'remainder:plates:scutes';
  all.frustumCulled = false;
  group.add(all);
  const sockets: THREE.Object3D[] = [];
  /** Where each plate is in its move, in its socket's frame. Not drawn: the instance copies it. */
  const poses: THREE.Object3D[] = [];
  const up = new Array<boolean>(12).fill(false);
  const seen = new Array<boolean>(12).fill(false);
  /** 1 growing, -1 falling, 0 neither. */
  const anim = new Array<number>(12).fill(0);
  const clock = new Array<number>(12).fill(0);
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const scratch = new THREE.Matrix4();

  for (let i = 0; i < 12; i++) {
    const site = plateSite(i);
    const socket = new THREE.Object3D();
    socket.name = `plate_${i}`;
    if (i === 0) {
      // On the roof of intake 1's hopper.
      polar(socket.position, site.bearing, 5.75, 4.86);
      socket.rotation.set(-1.43, yawOut(site.bearing), 0, 'YXZ');
    } else {
      polar(socket.position, site.bearing, site.r, site.y);
      socket.rotation.set([-0.36, -0.25, -0.2][Math.floor(i / 4)]!, yawOut(site.bearing), ((i * 5) % 6) * (Math.PI / 3) * (i % 2 ? 1 : 0) + 0.12 * Math.sin(i * 2.4), 'YXZ');
    }
    const pose = new THREE.Object3D();
    socket.add(pose);
    group.add(socket);
    sockets.push(socket);
    poses.push(pose);
  }

  const write = (i: number): void => {
    if (!seen[i]) { all.setMatrixAt(i, zero); all.instanceMatrix.needsUpdate = true; return; }
    const socket = sockets[i]!, pose = poses[i]!;
    socket.updateMatrix();
    pose.updateMatrix();
    all.setMatrixAt(i, scratch.multiplyMatrices(socket.matrix, pose.matrix));
    all.instanceMatrix.needsUpdate = true;
  };
  const rest = (i: number): void => {
    const m = poses[i]!;
    seen[i] = up[i]!;
    m.position.set(0, 0, 0);
    m.rotation.set(0, 0, 0);
    m.scale.setScalar(1);
    write(i);
  };
  for (let i = 0; i < 12; i++) rest(i);

  const plates: Plates = {
    group,
    sockets,
    get count() { return up.reduce((n, v) => n + (v ? 1 : 0), 0); },
    setCount(n) {
      for (let i = 0; i < 12; i++) { up[i] = i < n; anim[i] = 0; rest(i); }
    },
    setMask(mask) {
      for (let i = 0; i < 12; i++) {
        const want = !!mask[i];
        if (want === up[i]) continue;
        up[i] = want;
        if (anim[i] === (want ? 1 : -1)) continue;
        anim[i] = 0;
        rest(i);
      }
    },
    grow(i) {
      if (i < 0 || i > 11) return;
      up[i] = true; anim[i] = 1; clock[i] = 0;
      seen[i] = true;
    },
    shed(i) {
      if (i < 0 || i > 11 || !seen[i]) return;
      up[i] = false; anim[i] = -1; clock[i] = 0;
    },
    update(dt) {
      for (let i = 0; i < 12; i++) {
        if (anim[i] === 0) continue;
        const m = poses[i]!;
        const t = (clock[i] = clock[i]! + dt);
        if (anim[i] === 1) {
          // Wells up out of the mass, a little too far, and sets.
          const u = sat(t / GROW);
          const s = ease(u) * (1 + 0.1 * Math.sin(Math.PI * u));
          m.scale.set(mix(0.2, 1, s), mix(0.2, 1, s), mix(0.5, 1, ease(u)));
          m.position.z = mix(-0.34, 0, ease(u));
          if (t >= GROW + 0.2) { anim[i] = 0; rest(i); } else write(i);
        } else {
          // Cracks off: a kick out from the surface, then it falls and turns over.
          const u = sat(t / SHED);
          m.position.z = 0.5 * Math.sin(Math.PI * Math.min(1, u * 1.6)) + u * 0.7;
          m.position.y = -5.5 * easeIn(u);
          m.rotation.set(2.2 * u, 0, 0.9 * u * (i % 2 ? 1 : -1));
          m.scale.setScalar(1 - 0.35 * easeIn(u));
          if (t >= SHED) { anim[i] = 0; rest(i); } else write(i);
        }
      }
    },
  };
  return plates;
}
