import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { Organ } from '../characters/anatomy/organId';
import { Gore4 } from '../core/gore4';
import { mulberry32 } from '../core/math';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { BloodField } from './blood';
import { ChunkField } from './chunks';
import { ImpactEvents } from './impacts';
import { OrganInertia } from './organInertia';
import { buildOrgans, ORGANS, type OrganKind } from './organs';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

function fixture(kind: OrganKind = 'liver') {
  const g = buildOrgans().get(kind)!;
  g.computeBoundingBox();
  const slots: { inertia?: OrganInertia }[] = [{}];
  OrganInertia.bind(kind, g, slots);
  const motion = slots[0]!.inertia!, q = new THREE.Quaternion();
  const low = g.getAttribute('aOrganLow') as THREE.InstancedBufferAttribute;
  const high = g.getAttribute('aOrganHigh') as THREE.InstancedBufferAttribute;
  motion.reset(q);
  const step = (frames: number, velocity: THREE.Vector3, resting = false, dt = 1 / 60) => {
    for (let i = 0; i < frames; i++) motion.advance(dt, q, velocity, resting);
  };
  return { g, motion, q, low, high, step };
}

// Evaluate the continuous section map at the actual triangles. Finite
// facets introduce a small volume error even with a unit Jacobian.
function volume({ g, low, high }: ReturnType<typeof fixture>): number {
  const pos = g.getAttribute('position'), indices = g.index!.array;
  const points = Array.from({ length: pos.count }, (_, i) => {
    const p = v().fromBufferAttribute(pos, i);
    const axis = low.getW(0) < 0 ? 'x' : 'y';
    const a = p[axis] < 0 ? low : high;
    const lag = v().fromBufferAttribute(a, 0), s = p[axis], u = s * Math.abs(a.getW(0));
    const axial = 0.5 * lag[axis] * u * Math.abs(u);
    p.divideScalar(Math.sqrt(1 + 3 * axial)).addScaledVector(lag, s * u);
    p[axis] = s * (1 + axial);
    return p;
  });
  let sum = 0;
  const cross = v();
  for (let i = 0; i < indices.length; i += 3) {
    sum += points[indices[i]!]!.dot(cross.crossVectors(points[indices[i + 1]!]!, points[indices[i + 2]!]!));
  }
  return sum / 6;
}

describe('inertia on the four loose organs', () => {
  it('carries the matching injured side, rejects other organs and clears only a dirty slot on reuse', () => {
    const { g, motion, q } = fixture('lung');
    const damage = g.getAttribute('aOrganDamage') as THREE.InstancedBufferAttribute;
    const wounds = [{ id: Organ.lungR, x: 3, y: -4, z: 0, loss: 0.25 },
      { id: Organ.heart, x: 0, y: 0, z: 1, loss: 1 }];
    motion.inherit(wounds, true);
    expect(damage.version).toBe(0);
    motion.inherit(wounds, false);
    expect(damage.getX(0)).toBeCloseTo(0.6);
    expect(damage.getY(0)).toBeCloseTo(-0.8);
    expect(damage.getW(0)).toBe(0.25);
    motion.quiver(v(1), v(), 0.3);
    motion.advance(1/30, q, v(-2, 5), false);
    expect(damage.getW(0)).toBe(0.25);
    motion.reset(q);
    expect([...damage.array]).toEqual([0,0,0,0]);
    motion.inherit(undefined);
    motion.reset(q);
    expect(damage.version).toBe(2);
    motion.inherit(wounds);
    expect(damage.getW(0)).toBe(0.25);
  });

  it('bounds loss and gives a centred injury a finite material direction', () => {
    const { g, motion } = fixture('heart');
    const damage = g.getAttribute('aOrganDamage') as THREE.InstancedBufferAttribute;
    const wound = { id: Organ.heart, x: 0, y: 0, z: 0, loss: 1.01 };
    motion.inherit([{ ...wound, y: Infinity }]);
    expect(damage.version).toBe(0);
    motion.inherit([wound]);
    expect([...damage.array]).toEqual([0,0,1,1]);
  });

  it('trails a launch, carries through a stop at different rates and fully resets a reused slot', () => {
    const samples = [30, 60, 120].map(hz => {
      const { low, high, motion, q, step } = fixture();
      step(hz / 30, v(0, 0, 5), false, 1 / hz);
      expect(high.getZ(0)).toBeLessThan(-0.07);
      step(hz, v(0, 0, 5), false, 1 / hz);
      step(hz / 10, v(), false, 1 / hz);
      expect(high.getZ(0)).toBeGreaterThan(low.getZ(0) + 0.04);
      const sample = [low.getZ(0), high.getZ(0)];
      motion.reset(q);
      for (const attr of [low, high]) expect(v().fromBufferAttribute(attr, 0).length()).toBe(0);
      step(5, v());
      expect(high.getZ(0)).toBe(0);
      return sample;
    });
    expect(samples[1]).toEqual(samples[0]);
    expect(samples[2]).toEqual(samples[0]);
  });

  it('opposes a roll, settles without idle uploads and responds to a nearby impact and loss of support', () => {
    const { low, high, q, motion, step } = fixture();
    for (let i = 1; i <= 6; i++) {
      q.setFromAxisAngle(v(0, 1), i * 0.15);
      step(1, v());
    }
    expect(low.getZ(0)).toBeLessThan(-0.05);
    expect(high.getZ(0)).toBeGreaterThan(0.05);
    step(150, v(), true);
    const version = high.version;
    expect(high.getY(0)).toBeCloseTo(-0.085, 5);
    step(30, v(), true);
    expect(high.version).toBe(version);
    motion.quiver(v(), v(-1), 1);
    step(1, v(), true, 0);
    expect(high.version).toBe(version);
    step(4, v(), true);
    expect(v().fromBufferAttribute(high, 0).applyQuaternion(q).x).toBeGreaterThan(0.06);
    step(150, v(), true);
    step(6, v(0, -2));
    expect(high.getY(0)).toBeGreaterThan(0);
  });

  it('bounds each end and preserves mesh volume during repeated hard reversals', () => {
    for (const kind of ORGANS) {
      const f = fixture(kind), initial = volume(f);
      for (let i = 0; i < 16; i++) {
        f.step(2, v(37, 56, -23).multiplyScalar(i % 2 ? -1 : 1), false, i % 3 ? 1 / 60 : 0.25);
        for (const a of [f.low, f.high]) expect(v().fromBufferAttribute(a, 0).length()).toBeLessThan(0.261);
        expect(Math.abs(volume(f) / initial - 1)).toBeLessThan(0.01);
      }
    }
  });

  it('keeps the same Rapier poses, instance matrices and random stream through a fall, rest, quiver and kick', async () => {
    async function run(enabled: boolean) {
      const physics = await Physics.create();
      physics.addStaticBox(v(0, -0.5), v(20, 0.5, 20), null, 'concrete');
      physics.flushQueries();
      const scene = new THREE.Scene(), feet = v(10), walk = v();
      const ctx = makeCtx({ physics, render: { scene } as unknown as Ctx['render'],
        player: { position: feet, velocity: walk } as Ctx['player'] });
      const field = new ChunkField(ctx, { drip() {}, splatRay() {}, stainBelow() {} } as unknown as BloodField, new ImpactEvents(ctx));
      const original = Gore4.viscera;
      const random = vi.spyOn(Math, 'random').mockImplementation(mulberry32(204));
      try {
        Gore4.viscera = enabled;
        const piece = field.spawn('liver', 0, 1.5, 0, 1, 0, 0, 0.14)!;
        const mesh = (field as unknown as { meshes: Map<string, THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>> }).meshes.get('liver')!;
        const shader = { ...THREE.ShaderLib.physical, uniforms: {} } as THREE.WebGLProgramParametersWithUniforms;
        mesh.material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
        const a = mesh.geometry.getAttribute('aOrganHigh') as THREE.InstancedBufferAttribute;
        expect(!!a).toBe(enabled);
        expect(shader.vertexShader.includes('transformed = organPosition')).toBe(enabled);
        if (enabled) expect(shader.vertexShader).toContain('vMembrane = position');
        piece.inertia?.inherit([{ id: Organ.liver, x: 1, y: 0, z: 1, loss: 0.31 }]);
        expect(shader.vertexShader.includes('vOrganCut')).toBe(enabled);
        expect(shader.fragmentShader.includes('vOrganCut')).toBe(enabled);
        const samples = [];
        for (let i = 0; i < 225; i++) {
          if (i === 170) {
            expect(field.bodies).toBe(0);
            field.quiver(piece.p.clone().add(v(-0.5)), 1);
          }
          if (i === 190) {
            feet.copy(piece.p).add(v(-0.43));
            walk.x = 4;
          }
          if (i === 191) {
            expect(field.bodies).toBe(1);
            feet.setX(10);
          }
          ctx.time.tick(1 / 60);
          physics.step(ctx.time.dt);
          field.update(ctx.time.dt);
          if (enabled && i === 4) expect(v().fromBufferAttribute(a, 0).length()).toBeGreaterThan(0.005);
          samples.push([...piece.p.toArray(), ...piece.q.toArray(), ...mesh.instanceMatrix.array.slice(0, 16)]);
        }
        return { samples, draws: random.mock.calls.length };
      } finally {
        random.mockRestore();
        Gore4.viscera = original;
        field.clear();
        physics.world.free();
      }
    }
    expect(await run(true)).toEqual(await run(false));
  });
});
