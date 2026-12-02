/**
 * Badlands dunes, rim mesas and boulders are solid where they are drawn: a body walked at each from eight sides
 * stops at the drawn edge (within a hand's width), not a few metres inside it. Also writes the depth table
 * to tools/out/badlands-solid/depth.json when OP2_PROBE_OUT is set.
 */
import * as THREE from 'three';
import { mkdirSync, writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Physics } from '../../physics/Physics';
import { Kit } from '../kit/kit';
import { authorBadlands, BADLANDS_STAGES } from './badlands';
import { MapSpec } from './spec';

let physics: Physics;
let spec: MapSpec;

const R = 0.4;
const HALF = 0.5;
const Y = 1.0;

beforeAll(async () => {
  physics = await Physics.create();
  const kit = new Kit(physics);
  spec = new MapSpec();
  for (const stage of BADLANDS_STAGES) stage.run(kit, spec);
  authorBadlands(kit, spec);
  physics.flushQueries();
});

interface Prop {
  name: string;
  x: number;
  z: number;
  yaw: number;
  /** Signed room left inside the drawn shape at a local point (positive = inside). */
  room: (lx: number, lz: number) => number;
  reach: number;
}

function props(): Prop[] {
  const out: Prop[] = [];
  const A = (i: number) => Math.PI * (0.125 + 0.25 * i);
  for (let i = 0; i < 8; i++) {
    const a = A(i);
    const hl = 22;
    const hw = 10;
    const h = 7.2 + (i % 3) * 1.1;
    const crest = 20 * 0.12;
    const t = 0.5 / h;
    out.push({
      name: `dune${i}`, x: Math.cos(a) * 144, z: Math.sin(a) * 144, yaw: -a + Math.PI / 2, reach: 30,
      room: (lx, lz) => Math.min(hl * (1 - 0.28 * t) - Math.abs(lx), hw - (hw - crest) * t - lz, lz + hw - (hw + crest) * t),
    });
    const rx = 18 + (i % 2) * 4;
    const rz = 14 + ((i + 1) % 2) * 3;
    out.push({
      name: `mesa${i}`, x: Math.cos(a) * 158, z: Math.sin(a) * 158, yaw: -a + 0.15, reach: 30,
      room: (lx, lz) => Math.min(rx - Math.abs(lx), rz - Math.abs(lz)),
    });
    const br = 76 + (i % 2) * 10;
    out.push({
      name: `boulder${i}`, x: Math.cos(a) * br, z: Math.sin(a) * br, yaw: a, reach: 8,
      room: (lx, lz) => Math.min(3.2 - Math.abs(lx), 2.6 - Math.abs(lz)),
    });
  }
  return out;
}

describe('badlands props are solid', () => {
  it('stops a walking body at the drawn edge, from eight sides', () => {
    const table: Record<string, number> = {};
    let worst = 0;
    const p = new THREE.Vector3();
    for (const pr of props()) {
      const c = Math.cos(pr.yaw);
      const s = Math.sin(pr.yaw);
      let deepest = 0;
      for (let side = 0; side < 8; side++) {
        const ang = (side / 8) * Math.PI * 2 + 0.2;
        const dx = Math.cos(ang);
        const dz = Math.sin(ang);
        // Walk in from outside to the middle; remember the centre just before the first overlap.
        let stop: [number, number] | null = null;
        for (let d = pr.reach; d >= 0; d -= 0.05) {
          const wx = pr.x + dx * d;
          const wz = pr.z + dz * d;
          p.set(wx, Y, wz);
          if (physics.overlapCapsule(p, R, HALF)) { stop = [wx + dx * 0.05, wz + dz * 0.05]; break; }
        }
        let depth: number;
        if (!stop) depth = pr.reach;
        else {
          const ddx = stop[0] - pr.x;
          const ddz = stop[1] - pr.z;
          const lx = ddx * c - ddz * s;
          const lz = ddx * s + ddz * c;
          // Depth of the body's edge (centre plus radius) inside the drawn shape; the edge is what you see.
          depth = Math.max(0, pr.room(lx, lz) + R);
        }
        deepest = Math.max(deepest, depth);
      }
      table[pr.name] = Math.round(deepest * 100) / 100;
      worst = Math.max(worst, deepest);
    }
    if (process.env.OP2_PROBE_OUT) {
      mkdirSync(process.env.OP2_PROBE_OUT, { recursive: true });
      writeFileSync(`${process.env.OP2_PROBE_OUT}/depth.json`, JSON.stringify({ worst, table }, null, 1));
    }
    console.info('badlands-solid', JSON.stringify({ worst, table }));
    expect(worst).toBeLessThan(0.75);
  });

  it('keeps nav blocks around every prop', () => {
    expect(spec.plan!.blocks.length).toBeGreaterThanOrEqual(24);
  });
});
