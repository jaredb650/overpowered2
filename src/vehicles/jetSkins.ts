/** Fixed skins are merged by finish in flight. The same recipes can instead send each
 * assembly to a separate builder for breakup, without splitting triangles at run time. */
import * as THREE from 'three';
import { bubble, foil, shell, type SkinBuilder } from './aero';

export type JetSkin = 'raptor' | 'hornet' | 'harrier' | 'lancer' | 'warthog';
export interface Assemblies {
  core: SkinBuilder;
  port?: SkinBuilder;
  starboard?: SkinBuilder;
  tail?: SkinBuilder;
  nose?: SkinBuilder;
  glass?: SkinBuilder;
  engineL?: SkinBuilder;
  engineR?: SkinBuilder;
}

const steel = '#343f4c',
  rim = '#9baaba',
  inset = '#101821';
const alongZ = [Math.PI / 2, 0, 0] as const;
const paint = {
  raptor: ['#596a7c', '#9baebe', '#405165', '#29455e'],
  hornet: ['#8796a4', '#becbd1', '#637587', '#d9a432'],
  harrier: ['#506363', '#879795', '#344749', '#79cbb0'],
  lancer: ['#445162', '#798898', '#303c4b', '#bd812e'],
  warthog: ['#64737a', '#8c9a9b', '#44575d', '#c6ab69'],
} as const;

function nacelle(b: SkinBuilder, x: number, y: number, z: number, radius: number, length: number, color: string) {
  // A rolled cowl around a recessed dark fan face. The outer tube is open at both ends.
  const profile = [
    [0.62, -1.21],
    [0.79, -1.04],
    [0.98, -0.84],
    [1, -0.24],
    [0.98, -0.06],
    [0.92, 0],
    [0.82, 0],
    [0.77, -0.05],
    [0.76, -0.2],
  ];
  const lathe = new THREE.LatheGeometry(
    profile.map(([r, d]) => new THREE.Vector2(r * radius, d * length)),
    28,
  );
  b.solid(lathe, color, { at: [x, y, z], rot: alongZ }, 'armor', true);
  b.solid(new THREE.TorusGeometry(0.87 * radius, 0.058 * radius, 6, 28), rim, { at: [x, y, z] }, 'metal', true);
  b.cyl(0.8 * radius, 0.77 * radius, 0.06, 24, inset, { at: [x, y, z - 0.16 * length], rot: alongZ });
  for (let i = 0; i < 14; i++) {
    const a = (i * Math.PI) / 7;
    b.box(
      0.064 * radius,
      0.59 * radius,
      0.055,
      '#465462',
      {
        at: [x + 0.46 * radius * Math.sin(a), y + 0.46 * radius * Math.cos(a), z - 0.15 * length + 0.04],
        rot: [0, 0.4, -a],
      },
      'metal',
    );
  }
  b.cyl(0.075 * radius, 0.23 * radius, 0.12 * length, 16, steel, { at: [x, y, z - 0.085 * length], rot: alongZ });
}

function exhaust(b: SkinBuilder, x: number, y: number, z: number, r: number) {
  const profile = [
    [0.69, 0.65],
    [0.76, 0],
    [0.9, 0],
    [1, 0.62],
    [1.08, 1.12],
    [1, 1.55],
  ];
  const g = new THREE.LatheGeometry(
    profile.map(([a, d]) => new THREE.Vector2(a * r, d * r)),
    20,
  );
  b.solid(g, '#58616c', { at: [x, y, z], rot: alongZ }, 'metal', false);
  b.cyl(0.78 * r, 0.78 * r, 0.06, 20, inset, { at: [x, y, z + 0.54 * r], rot: alongZ });
  b.solid(new THREE.TorusGeometry(0.84 * r, 0.045 * r, 5, 20), rim, { at: [x, y, z] }, 'metal', true);
  for (let i = 0; i < 14; i++) {
    const a = (i * Math.PI) / 7;
    b.box(
      0.065 * r,
      0.085 * r,
      0.86 * r,
      steel,
      { at: [x + Math.sin(a) * 0.99 * r, y + Math.cos(a) * 0.99 * r, z + 0.5 * r], rot: [-0.15 * Math.cos(a), 0.15 * Math.sin(a), -a] },
      'metal',
    );
  }
}

function fighter(kind: 'raptor' | 'hornet' | 'harrier', parts: Assemblies) {
  const { core, nose = core, tail = core, glass = nose } = parts;
  const stealth = kind === 'raptor',
    vtol = kind === 'harrier';
  const colors = paint[kind],
    [base, light, dark, accent] = colors;
  const end = vtol ? 5.6 : stealth ? 6.45 : 6.1;
  const power = stealth ? 0.64 : 0.88;
  core.solid(
    shell(
      [
        [-4.92, vtol ? 0.16 : 0.84, 0.38, vtol ? 0.02 : -0.29],
        [-4.18, vtol ? 0.35 : 1.04, 0.51, -0.31],
        [-2.55, vtol ? 0.61 : 1.23, 0.61, -0.46],
        [-1.05, vtol ? 0.79 : 1.31, 0.7, -0.54],
        [0.55, vtol ? 0.86 : 1.12, 0.79, -0.57],
        [1.28, 0.85, 0.79, -0.56],
      ],
      power,
    ),
    base,
  );
  nose.solid(
    shell(
      [
        [1.28, 0.85, 0.79, -0.56],
        [2.15, 0.77, 0.73, -0.54],
        [3.22, 0.64, 0.57, -0.47],
        [3.88, 0.55, 0.42, -0.4],
        [4.22, 0.49, 0.33, -0.36],
      ],
      power,
    ),
    base,
  );
  nose.solid(
    shell(
      [
        [4.22, 0.49, 0.33, -0.36],
        [4.28, 0.477, 0.316, -0.35],
      ],
      power,
    ),
    steel,
  );
  nose.solid(
    shell(
      [
        [4.28, 0.477, 0.316, -0.35],
        [(end + 4.28) / 2, 0.285, 0.16, -0.27],
        [end - 0.17, 0.094, -0.002, -0.164],
        [end, 0.022, -0.07, -0.106],
      ],
      power,
    ),
    stealth ? '#78899a' : dark,
  );
  core.solid(
    shell([
      [-4.48, 0.1, 0.44, 0.36],
      [-2.2, 0.38, 0.76, 0.46],
      [-0.28, 0.55, 0.97, 0.54],
      [1.45, 0.53, 1.11, 0.53],
    ]),
    dark,
  );
  bubble(
    glass,
    [
      [0.22, 0.3, 0.95, 0.57],
      [0.83, 0.46, 1.17, 0.55],
      [1.54, 0.54, 1.38, 0.5],
      [2.22, 0.53, 1.44, 0.43],
      [2.83, 0.48, 1.33, 0.41],
      [3.29, 0.39, 1.07, 0.39],
      [3.72, 0.27, 0.68, 0.3],
      [3.92, 0.18, 0.45, 0.27],
    ],
    stealth ? '#8e612c' : '#21445c',
    stealth ? [1] : [1, 4],
  );
  // A single tail box joins the two stabilators, including after separation.
  tail.solid(
    shell(
      [
        [-5.08, 0.19, 0.26, 0.055],
        [-4.51, vtol ? 0.4 : 1.16, 0.37, -0.12],
        [-3.52, vtol ? 0.43 : 1.24, 0.44, -0.21],
        [-2.84, 0.38, 0.32, 0.02],
      ],
      0.64,
    ),
    dark,
  );
  for (const s of [-1, 1]) {
    const wing = (s < 0 ? parts.starboard : parts.port) ?? core;
    const engine = (s < 0 ? parts.engineR : parts.engineL) ?? core;
    if (vtol) {
      nacelle(engine, s * 0.9, 0.06, 2.25, 0.54, 2.9, base);
      foil(
        wing,
        s,
        [
          [0.58, 1.78, -1.86, 0.46, 0.42],
          [1.6, 1.29, -1.93, 0.39, 0.29],
          [4.98, -1.15, -2.46, 0.08, 0.11],
          [5.23, -1.4, -2.38, 0.05, 0.08],
        ],
        colors,
      );
      foil(
        tail,
        s,
        [
          [0.1, -3.3, -5.07, 0.27, 0.19],
          [2.03, -4.65, -5.45, -0.03, 0.08],
          [2.17, -4.83, -5.4, -0.05, 0.05],
        ],
        colors,
      );
      for (let i = 0; i < 5; i++) engine.box(0.05, 0.4, 0.073, inset, { at: [s * 1.418, 0.12, 1.21 + i * 0.137], rot: [-0.24, 0, 0] });
    } else {
      // The leading-edge extensions, inlets and engine shoulders blend into the wing roots.
      foil(
        core,
        s,
        [
          [0.45, 3.97, -3.95, 0.21, 0.21],
          [1.53, 1.66, -3.94, 0.18, 0.29],
          [1.86, 0.6, -3.1, 0.17, 0.19],
        ],
        [base, light, dark, base],
      );
      const x = s * (stealth ? 1.13 : 1.02),
        z = stealth ? 2.57 : 1.87;
      engine.solid(
        shell(
          [
            [-4.76, 0.42, 0.43, -0.31],
            [-3.22, 0.57, 0.57, -0.4],
            [-1.46, 0.6, 0.54, -0.54],
            [z - 0.57, 0.51, 0.38, -0.5],
            [z, 0.43, 0.32, -0.46],
          ],
          0.49,
        ),
        dark,
        { at: [x, 0, 0] },
      );
      engine.solid(
        shell(
          [
            [-0.16, 0.445, 0.32, -0.46],
            [0.02, 0.46, 0.34, -0.48],
          ],
          0.45,
        ),
        light,
        { at: [x, 0, z], rot: [0, 0, -s * 0.19] },
      );
      engine.solid(
        shell(
          [
            [0, 0.404, 0.268, -0.41],
            [0.04, 0.394, 0.254, -0.398],
          ],
          0.45,
        ),
        inset,
        { at: [x, 0, z], rot: [0, 0, -s * 0.19] },
      );
      engine.solid(
        shell([
          [-4.84, 0.37, 0.42, -0.27],
          [-3.75, 0.53, 0.64, -0.31],
          [-1.4, 0.56, 0.73, -0.33],
          [0.7, 0.38, 0.62, -0.24],
        ]),
        base,
        { at: [s * 0.56, 0, 0] },
      );
      for (let i = 0; i < 6; i++) {
        engine.box(0.31, 0.036, 0.066, steel, { at: [s * 0.64, 0.713 - i * 0.006, -1.54 - i * 0.155], rot: [-0.02, s * 0.31, 0] });
      }
      if (!stealth) exhaust(engine, s * 0.44, 0.08, -5.43, 0.42);
      foil(
        wing,
        s,
        stealth
          ? [
              [1.03, 2.2, -3.42, 0.17, 0.34],
              [1.9, 1.42, -3.58, 0.16, 0.26],
              [4.49, -1.24, -2.52, 0.13, 0.103],
              [4.8, -1.6, -2.37, 0.12, 0.072],
            ]
          : [
              [1, 1.44, -2.22, 0.23, 0.29],
              [1.82, 0.95, -2.28, 0.24, 0.24],
              [3.82, -0.19, -2.06, 0.24, 0.15],
              [4.74, -0.67, -2.05, 0.24, 0.1],
              [4.92, -0.79, -2.02, 0.24, 0.08],
            ],
        colors,
      );
      foil(
        tail,
        s,
        [
          [0.57, -2.97, -5.26, 0.07, 0.21],
          [1.52, -3.48, -5.47, 0.04, 0.14],
          [2.83, -4.52, -5.19, 0, 0.09],
          [3.03, -4.78, -5.1, -0.02, 0.05],
        ],
        colors,
      );
      foil(
        tail,
        s,
        [
          [0.58, -1.91, -4.61, -0.81, 0.25],
          [1.03, -2.31, -4.74, -0.81, 0.19],
          [2.56, -3.88, -4.98, -0.81, 0.104],
          [2.76, -4.09, -4.95, -0.81, 0.08],
        ],
        [dark, base, steel, stealth ? '#52bace' : accent],
        stealth ? 1.14 : 1.26,
      );
    }
    const tip = vtol ? [5.21, 0.069, -1.86] : stealth ? [4.78, 0.12, -1.81] : [4.93, 0.28, -1.21];
    wing.glow(new THREE.SphereGeometry(0.068, 8, 6), s > 0 ? '#ff3028' : '#24ff6a', 4, { at: [s * tip[0], tip[1], tip[2]] });
  }
  if (vtol)
    foil(
      tail,
      1,
      [
        [0.2, -2.1, -5.08, 0, 0.33],
        [0.88, -2.91, -5.32, 0, 0.24],
        [2.48, -4.31, -5.53, 0, 0.11],
        [2.68, -4.5, -5.54, 0, 0.08],
      ],
      colors,
      Math.PI / 2,
    );
}

export function swingWing(b: SkinBuilder, s: number) {
  foil(
    b,
    s,
    [
      [-0.33, 1.35, -2.95, 0, 0.52],
      [2.4, 0.41, -2.97, 0, 0.39],
      [6.5, -1.15, -3.49, -0.02, 0.26],
      [10.49, -2.96, -4.06, -0.05, 0.14],
      [10.94, -3.25, -4.01, -0.05, 0.09],
    ],
    paint.lancer,
  );
  for (const x of [2.8, 5.2, 7.6]) {
    b.solid(
      shell([
        [-0.81, 0.028, 0.04, -0.04],
        [-0.23, 0.11, 0.12, -0.14],
        [0.54, 0.09, 0.15, -0.11],
        [0.86, 0.026, 0.03, -0.03],
      ]),
      steel,
      { at: [s * x, -0.12, -2.24 - x * 0.135] },
    );
  }
  b.glow(new THREE.SphereGeometry(0.092, 8, 6), s > 0 ? '#ff2020' : '#24ff6a', 5, { at: [s * 10.9, -0.05, -3.54] });
}

function lancer(parts: Assemblies) {
  const { core, nose = core, tail = core, glass = nose } = parts;
  const colors = paint.lancer,
    [base, light, dark] = colors;
  core.solid(
    shell([
      [-9.5, 1.14, 1.04, -0.42],
      [-6.6, 1.6, 1.23, -0.72],
      [-3.12, 2.35, 1.29, -0.89],
      [0.92, 2.8, 1.37, -0.93],
      [3.86, 2.23, 1.32, -0.9],
      [5.6, 1.65, 1.29, -0.85],
    ]),
    base,
  );
  nose.solid(
    shell([
      [5.6, 1.65, 1.29, -0.85],
      [7.02, 1.39, 1.26, -0.79],
      [8.8, 1.27, 1.09, -0.69],
      [10.5, 1.05, 0.74, -0.61],
      [11.52, 0.82, 0.49, -0.48],
    ]),
    base,
  );
  nose.solid(
    shell([
      [11.52, 0.82, 0.49, -0.48],
      [12.7, 0.54, 0.26, -0.39],
      [14.05, 0.14, 0.03, -0.19],
      [14.3, 0.05, -0.02, -0.14],
    ]),
    dark,
  );
  tail.solid(
    shell([
      [-13.5, 0.34, 0.62, -0.2],
      [-12.56, 0.65, 0.83, -0.25],
      [-9.5, 1.14, 1.04, -0.42],
    ]),
    base,
  );
  core.solid(
    shell([
      [-8, 0.21, 1.18, 0.63],
      [-4, 0.69, 1.42, 0.81],
      [4, 0.71, 1.47, 0.87],
      [6.9, 0.94, 1.62, 0.72],
    ]),
    dark,
  );
  bubble(
    glass,
    [
      [5.88, 0.63, 1.46, 0.82],
      [6.84, 0.98, 1.72, 0.79],
      [7.82, 1.15, 1.88, 0.74],
      [8.85, 1.14, 1.79, 0.63],
      [9.54, 1.01, 1.44, 0.54],
      [10.35, 0.57, 0.82, 0.5],
    ],
    '#183247',
    [1, 2, 3],
    0.056,
  );
  glass.solid(
    shell([
      [6.1, 0.51, 1.54, 1.15],
      [7.72, 0.81, 1.91, 1.35],
      [8.88, 0.7, 1.82, 1.37],
      [9.1, 0.45, 1.73, 1.5],
    ]),
    base,
  );
  for (const s of [-1, 1]) {
    const engine = (s < 0 ? parts.engineR : parts.engineL) ?? core;
    const x = s * 2.65;
    foil(
      core,
      s,
      [
        [0.68, 7.28, -8.21, 0.32, 1.34],
        [2.43, 4.64, -7.49, 0.32, 0.91],
        [3.63, 2.86, -5.84, 0.28, 0.65],
        [4.24, 1.8, -2.52, 0.27, 0.36],
      ],
      [base, light, dark, base],
    );
    foil(
      tail,
      s,
      [
        [0, -9.55, -12.8, 2.32, 0.42],
        [4.13, -12.37, -13.55, 2.32, 0.19],
        [4.47, -12.79, -13.51, 2.32, 0.13],
      ],
      colors,
    );
    foil(
      nose,
      s,
      [
        [0.74, 11.52, 10.04, -0.1, 0.18],
        [2.08, 10.4, 9.97, -0.45, 0.07],
      ],
      colors,
    );
    engine.solid(
      shell(
        [
          [-8.05, 0.98, -0.16, -1.17],
          [-6.31, 1.14, 0.23, -1.28],
          [-2, 1.21, 0.24, -1.34],
          [-0.48, 1.09, -0.02, -1.27],
        ],
        0.53,
      ),
      dark,
      { at: [x, 0, 0] },
    );
    engine.solid(
      shell(
        [
          [-0.53, 1.03, -0.08, -1.21],
          [-0.44, 1, -0.11, -1.16],
        ],
        0.43,
      ),
      inset,
      { at: [x, 0, 0] },
    );
    engine.box(0.11, 1.15, 0.72, light, { at: [x, -0.64, -0.68] });
    for (const dx of [-0.52, 0.52]) exhaust(engine, x + dx, -0.68, -9.04, 0.49);
  }
  foil(
    tail,
    1,
    [
      [0.47, -6.09, -12.99, 0, 0.68],
      [1.41, -8.12, -13.32, 0, 0.5],
      [4.02, -11.01, -13.15, 0, 0.24],
      [4.3, -11.39, -13.14, 0, 0.16],
    ],
    colors,
    Math.PI / 2,
  );
}

export function jetSkin(kind: JetSkin, parts: Assemblies) {
  if (kind === 'lancer') lancer(parts);
  else if (kind === 'warthog') warthog(parts);
  else fighter(kind, parts);
}

function warthog(parts: Assemblies) {
  const { core, nose = core, tail = core, glass = nose } = parts;
  const colors = paint.warthog,
    [base, light, dark] = colors;
  core.solid(
    shell([
      [-5.9, 0.59, 0.83, -0.4],
      [-3.41, 0.86, 1.14, -0.82],
      [-1, 1.07, 1.12, -1.03],
      [2, 1, 1.07, -0.99],
    ]),
    base,
  );
  nose.solid(
    shell([
      [2, 1, 1.07, -0.99],
      [3.6, 0.94, 1.02, -0.94],
      [5.42, 0.86, 0.77, -0.87],
      [6.68, 0.82, 0.54, -0.81],
      [7.56, 0.64, 0.28, -0.7],
      [7.95, 0.42, 0.11, -0.62],
      [8.08, 0.28, 0.03, -0.49],
    ]),
    base,
  );
  nose.solid(
    shell([
      [5, 0.62, 0.95, 0.49],
      [6.34, 0.53, 0.72, 0.28],
      [7.58, 0.35, 0.31, 0.16],
    ]),
    dark,
  );
  bubble(
    glass,
    [
      [1.69, 0.32, 1.13, 0.7],
      [2.67, 0.61, 1.5, 0.66],
      [3.76, 0.71, 1.83, 0.56],
      [4.86, 0.67, 1.78, 0.49],
      [5.51, 0.55, 1.37, 0.44],
      [6.21, 0.38, 0.76, 0.4],
    ],
    '#183447',
    [1, 3, 4],
    0.05,
  );
  tail.solid(
    shell([
      [-8.66, 0.17, 0.44, 0.04],
      [-7.41, 0.4, 0.59, -0.16],
      [-5.9, 0.59, 0.83, -0.4],
    ]),
    dark,
  );
  for (const s of [-1, 1]) {
    const wing = (s < 0 ? parts.starboard : parts.port) ?? core;
    const engine = (s < 0 ? parts.engineR : parts.engineL) ?? core;
    foil(
      wing,
      s,
      [
        [0.47, 2.33, -1.48, -0.39, 0.58],
        [2.67, 2.29, -1.4, -0.39, 0.47],
        [7.13, 1.9, -0.91, -0.27, 0.32],
        [10.38, 1.42, -0.62, -0.02, 0.19],
        [10.72, 1.19, -0.43, 0.02, 0.12],
      ],
      colors,
    );
    wing.solid(
      shell([
        [-1.39, 0.14, -0.36, -0.67],
        [0.64, 0.47, -0.19, -1.17],
        [2.05, 0.42, -0.31, -1.14],
        [2.49, 0.22, -0.52, -0.94],
        [2.56, 0.11, -0.64, -0.84],
      ]),
      dark,
      { at: [s * 2.63, 0, 0] },
    );
    nacelle(engine, s * 1.49, 1.07, -1.46, 0.87, 2.9, base);
    exhaust(engine, s * 1.49, 1.07, -5.55, 0.56);
    engine.solid(
      shell([
        [-4.79, 0.12, 1.22, 0.03],
        [-3.1, 0.48, 1.3, -0.1],
        [-1.86, 0.18, 1.18, 0.16],
      ]),
      dark,
      { at: [s * 0.92, 0, 0] },
    );
    foil(
      tail,
      s,
      [
        [0, -6.14, -8.47, 0.13, 0.32],
        [2.88, -6.38, -8.65, 0.18, 0.19],
        [3.22, -6.58, -8.52, 0.18, 0.12],
      ],
      colors,
    );
    foil(
      tail,
      1,
      [
        [-0.66, -6.63, -8.42, s * 2.86, 0.15],
        [0.29, -6.22, -8.58, s * 2.86, 0.27],
        [2.45, -6.92, -8.73, s * 2.86, 0.14],
        [2.71, -7.12, -8.71, s * 2.86, 0.1],
      ],
      [dark, light, base, colors[3]],
      Math.PI / 2,
    );
    wing.glow(new THREE.SphereGeometry(0.092, 8, 6), s > 0 ? '#ff2020' : '#20ff60', 5, { at: [s * 10.68, 0.027, 0.31] });
  }
}
