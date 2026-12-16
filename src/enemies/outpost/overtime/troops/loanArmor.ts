import * as THREE from 'three';
import { HumanoidBone as B } from '../../../../characters/rig';
import type { Ctx } from '../../../../core/contracts';
import { ModelBuilder } from '../../../../progression/modelkit';
import { panel, shell } from '../plating';

const iron = 0x222935,
  enamel = 0x646f78,
  edge = 0xaab8ba,
  rubber = 0x10141c,
  paint = 0xe0a039;
const armour = new Map<string, THREE.BufferGeometry>();
const materials = new WeakMap<object, THREE.Material>();

/** Shared rigid pieces riding the same bones as the skinned body. No per-spawn tessellation. */
export function loanArmor(attach: (bone: number, name: string) => THREE.Group, ctx?: Ctx): void {
  const bank = ctx?.render?.materials;
  const key = bank ?? armour;
  let material = materials.get(key);
  if (!material) {
    const steel = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.43, roughness: 0.42 });
    material = bank?.patch ? bank.patch(steel) : steel;
    materials.set(key, material);
  }
  function fit(bone: number, name: string, build: (b: ModelBuilder) => void): void {
    let geo = armour.get(name);
    if (!geo) {
      const b = new ModelBuilder();
      build(b);
      geo = b.solidGeometry()!;
      armour.set(name, geo);
    }
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    attach(bone, name).add(mesh);
  }
  // Chest is invulnerable. Cover the old glowing circle with two interlocking armour leaves.
  fit(B.chest, 'cuirass', (b) => {
    panel(
      b,
      [
        [-0.144, 0.284],
        [0.144, 0.284],
        [0.18, 0.14],
        [0.095, -0.016],
        [-0.095, -0.016],
        [-0.18, 0.14],
      ],
      0.062,
      0.01,
      rubber,
      { at: [0, 0, 0.181] },
    );
    for (const s of [-1, 1]) {
      const half = (x: number, y: number): [number, number] => [x * s, y];
      const rot: [number, number, number] = [-0.02, s * 0.235, 0];
      panel(
        b,
        [half(0.012, 0.263), half(0.191, 0.313), half(0.282, 0.237), half(0.248, 0.112), half(0.088, 0.032), half(0.012, 0.071)],
        0.048,
        0.009,
        enamel,
        { at: [0, 0, 0.247], rot },
      );
      panel(
        b,
        [half(0.023, 0.241), half(0.184, 0.283), half(0.241, 0.236), half(0.218, 0.207), half(0.03, 0.177)],
        0.012,
        0.003,
        iron,
        { at: [0, 0, 0.301], rot },
      );
      for (let i = 0; i < 3; i++) {
        const x = s * (0.105 + i * 0.04);
        b.cyl(0.009, 0.009, 0.02, 6, edge, {
          at: [x, 0.114 + i * 0.018, 0.303 - Math.abs(x) * 0.24],
          rot: [Math.PI / 2, s * 0.38, 0],
        });
      }
      // Raised cheek guards around the neck, leaving the sight exposed.
      panel(
        b,
        [
          [-0.18, -0.022],
          [-0.16, 0.128],
          [-0.117, 0.159],
          [0.015, 0.123],
          [0.112, 0.032],
          [0.094, -0.03],
        ],
        0.036,
        0.009,
        iron,
        { at: [s * 0.19, 0.317, 0], rot: [0, (s * Math.PI) / 2, s * -0.17] },
      );
    }
    // Inlaid twin service bars on the shield side.
    for (let i = 0; i < 2; i++)
      panel(
        b,
        [
          [0, 0],
          [0.026, 0.006],
          [0.046, 0.061],
          [0.02, 0.055],
        ],
        0.005,
        0.0015,
        paint,
        { at: [0.064 + i * 0.049, 0.187 + i * 0.011, 0.302 - i * 0.012], rot: [-0.02, 0.235, 0] },
      );
  });
  fit(B.head, 'mandible', (b) => {
    panel(
      b,
      [
        [-0.092, 0.054],
        [-0.072, -0.03],
        [-0.035, -0.06],
        [0.035, -0.06],
        [0.072, -0.03],
        [0.092, 0.054],
        [0, 0.022],
      ],
      0.04,
      0.008,
      iron,
      { at: [0, 0, 0.113], rot: [-0.15, 0, 0] },
    );
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++)
        b.cyl(0.005, 0.005, 0.058 - i * 0.009, 6, enamel, {
          at: [s * (0.012 + 0.019 * i), -0.012 + i * 0.004, 0.161],
          rot: [-0.15, 0, -s * 0.19],
        });
      b.cyl(0.045, 0.045, 0.045, 10, rubber, { at: [s * 0.123, 0.088, 0], rot: [0, 0, Math.PI / 2] });
      b.cyl(0.031, 0.031, 0.048, 8, edge, { at: [s * 0.127, 0.088, 0], rot: [0, 0, Math.PI / 2] });
    }
  });
  for (const s of [-1, 1]) {
    const left = s > 0;
    fit(left ? B.upperArmL : B.upperArmR, 'mantle' + s, (b) => {
      const rot: [number, number, number] = [0, 0, s * 0.28];
      // A deep composite shield shoulder, a cutaway on the cannon side.
      shell(
        b,
        [
          [-0.104, 0.169, 0.155, 0],
          [-0.061, 0.177, 0.176, 0],
          [0.105, 0.176, 0.179, 0],
          [0.174, 0.109, 0.126, 0],
        ],
        left ? enamel : iron,
        { at: [s * 0.029, 0.009, 0], rot, scale: [1, left ? 1.16 : 1.03, 1] },
        10,
      );
      for (let j = 0; j < 2; j++) {
        const y = -0.048 - j * 0.069;
        shell(
          b,
          [
            [-0.05, 0.154, 0.154, 0],
            [-0.026, 0.171, 0.167, 0],
            [0.005, 0.157, 0.158, 0],
          ],
          j === 0 ? (left ? iron : paint) : enamel,
          { at: [s * (0.039 + 0.02 * j), y, 0], rot },
          10,
        );
      }
      b.cyl(0.085, 0.085, 0.045, 12, rubber, { at: [s * 0.184, 0, 0], rot: [0, 0, Math.PI / 2 + s * 0.28] });
      b.cyl(0.058, 0.058, 0.048, 8, edge, { at: [s * 0.193, 0.003, 0], rot: [0, 0, Math.PI / 2 + s * 0.28] });
    });
    fit(left ? B.thighL : B.thighR, 'thighGuard' + s, (b) => {
      const rot: [number, number, number] = [0, s * 0.28, 0];
      panel(
        b,
        [
          [-0.097, -0.117],
          [-0.074, -0.065],
          [0.065, -0.051],
          [0.103, -0.166],
          [0.067, -0.338],
          [0.012, -0.391],
          [-0.079, -0.317],
        ],
        0.056,
        0.009,
        iron,
        { at: [s * 0.025, 0, 0.08], rot },
      );
      for (let j = 0; j < 3; j++)
        panel(
          b,
          [
            [-0.069, 0.008],
            [0.068, 0.032],
            [0.064, 0],
            [-0.061, -0.026],
          ],
          0.006,
          0.002,
          j === 0 ? enamel : iron,
          { at: [s * 0.039, -0.148 - j * 0.052, 0.141], rot },
        );
    });
    fit(left ? B.shinL : B.shinR, 'greave' + s, (b) => {
      panel(
        b,
        [
          [-0.091, 0.03],
          [0, 0.093],
          [0.091, 0.03],
          [0.077, -0.118],
          [0.014, -0.199],
          [-0.069, -0.14],
        ],
        0.067,
        0.01,
        enamel,
        { at: [0, 0, 0.076], rot: [-0.12, 0, 0] },
      );
      panel(
        b,
        [
          [-0.056, 0.014],
          [0, 0.05],
          [0.056, 0.014],
          [0.05, -0.038],
          [0, -0.079],
          [-0.05, -0.038],
        ],
        0.012,
        0.004,
        iron,
        { at: [0, 0, 0.146], rot: [-0.12, 0, 0] },
      );
      shell(
        b,
        [
          [-0.447, 0.102, 0.112, 0],
          [-0.404, 0.117, 0.124, 0],
          [-0.364, 0.113, 0.12, 0],
        ],
        iron,
      );
      shell(
        b,
        [
          [-0.392, 0.117, 0.126, 0],
          [-0.379, 0.117, 0.126, 0],
        ],
        edge,
      );
    });
  }
  fit(B.foreArmR, 'inductor', (b) => {
    const rot: [number, number, number] = [-0.076, 0, -0.31];
    for (let j = 0; j < 5; j++) {
      const d = 0.11 + j * 0.056;
      b.cyl(0.136, 0.137, 0.037, 10, j === 0 || j === 4 ? enamel : iron, { at: [-d * 0.306, -d * 0.946, d * 0.076], rot });
    }
    for (const x of [-0.097, 0.097])
      panel(
        b,
        [
          [-0.018, 0.106],
          [0.014, 0.135],
          [0.018, -0.118],
          [-0.003, -0.164],
          [-0.019, -0.132],
        ],
        0.033,
        0.005,
        edge,
        { at: [x - 0.078, -0.238, 0.07], rot },
      );
  });
}
