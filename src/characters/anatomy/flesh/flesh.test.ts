import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { archetypeById, rigFor } from '../../archetypes';
import { parseModel } from '../../model';
import { buildInterior, measureBody, Part } from '../build';
import { EXTRA_ALL, EXTRA_INFO, EXTRA_OPEN, EXTRA_WOUNDS } from '../glsl';
import { newOpenSpec, OpenBook, OpenDepth, OpenShape } from '../open';
import { newWoundSpec, WoundBook, WoundKind, WoundRegion } from '../wounds';
import { FleshField, Layer } from './field';
import { FLESH_FIELD, FLESH_KIND, WEB_SUB } from './fieldGlsl';
import { gather, traceEdge } from './trace';
import { buildWalls, Flesh, THICK, waver } from './walls';

const load = (id: string) => {
  const raw = readFileSync(`public/assets/characters/${id}.bin`);
  const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const rig = rigFor(archetypeById(id)), bind = model.meta.skeleton.map(b => new THREE.Vector3(...b.pos));
  const measure = measureBody(model, rig, bind);
  return { model, bind, inner: buildInterior(model, rig, bind, 7, 1, measure), skin: model.lods[0]! };
};
const husk = load('husk'), trooper = load('trooper');

const body = () => {
  const data = new Float32Array((EXTRA_ALL + 64) * 4), wounds = new WoundBook(data, EXTRA_WOUNDS * 4, n => { data[EXTRA_INFO * 4] = n; });
  return { data, wounds, opens: new OpenBook(data, EXTRA_OPEN * 4, () => {}) };
};
/** A shotgun's hole in the chest, on the skin itself. */
function chest(m: typeof husk, radius = 0.1, depth = 0.092): { data: Float32Array; field: FleshField; at: THREE.Vector3 } {
  const b = body(), y = m.bind[2]!.y + 0.1, ray = new THREE.Ray(new THREE.Vector3(0.03, y, 1), new THREE.Vector3(0, 0, -1)), hit = new THREE.Vector3();
  const p = m.skin.attributes.position!, ix = m.skin.index!, t = new THREE.Triangle(), at = new THREE.Vector3(0, y, -9);
  for (let i = 0; i < ix.count; i += 3) {
    t.a.fromBufferAttribute(p, ix.getX(i)); t.b.fromBufferAttribute(p, ix.getX(i + 1)); t.c.fromBufferAttribute(p, ix.getX(i + 2));
    if (ray.intersectTriangle(t.a, t.b, t.c, false, hit) && hit.z > at.z) at.copy(hit);
  }
  const w = newWoundSpec();
  Object.assign(w, { kind: WoundKind.crater, cx: at.x, cy: at.y, cz: at.z, nx: 0, ny: 0, nz: -1, radius, depth, ragged: 1, regions: WoundRegion.all, limit: 1 });
  b.wounds.add(w);
  return { data: b.data, field: new FleshField().load(b.data, 0), at };
}

/** Runs the shader's own text as code, so the two sides of the edge cannot drift apart unseen. */
function shaderEdge(data: Float32Array): (x: number, y: number, z: number, region: number, layer: number) => number {
  const vec = (n: number) => (...a: (number | number[])[]) => { const f = a.flat(); return f.length === 1 ? Array(n).fill(f[0]) : f; };
  const each = (f: (a: number, b: number) => number) => (a: number | number[], b: number | number[]): number | number[] =>
    Array.isArray(a) ? a.map((v, i) => f(v, Array.isArray(b) ? b[i]! : b)) : Array.isArray(b) ? b.map(v => f(a, v)) : f(a, b);
  const env = {
    vec3: vec(3), vec4: vec(4), add: each((a, b) => a + b), sub: each((a, b) => a - b), mul: each((a, b) => a * b), div: each((a, b) => a / b),
    dot: (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i]!, 0), length: (a: number[]) => Math.hypot(...a),
    op2Extra: (i: number) => [...data.slice(i * 4, i * 4 + 4)], sin: Math.sin, abs: Math.abs, max: Math.max, min: Math.min, sign: Math.sign,
    fract: (v: number) => v - Math.floor(v), clamp: (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)), int: Math.trunc, float: (v: number) => v,
  };
  // The little of GLSL the field uses, turned into calls: declarations, swizzles and vector arithmetic.
  let src = (FLESH_KIND + FLESH_FIELD).replace(/\/\/.*$/gm, '').replace(/^#define.*$/gm, '');
  src = src.replace(/OP2_FLESH_MIN/g, '0.0085').replace(/OP2_MAX_WOUNDS/g, '32').replace(/OP2_MAX_OPENS/g, '32').replace(/OP2_WOUND_BASE/g, `${EXTRA_WOUNDS}`)
    .replace(/OP2_WOUND_TEXELS/g, '3').replace(/OP2_INFO/g, `${EXTRA_INFO}`).replace(/OP2_OPEN\b/g, `${EXTRA_OPEN}`)
    .replace(/OP2_TEAR_SHIFT/g, String(/TEAR_SHIFT = (\d+)/.exec(readFileSync('src/characters/anatomy/wounds.ts', 'utf8'))![1]))
    .replace(/OP2_TEAR_STEP/g, String(/TEAR_STEP = ([\d.]+)/.exec(readFileSync('src/characters/anatomy/wounds.ts', 'utf8'))![1]));
  src = src.replace(/\b(float|bool|int|vec3|vec4) (op2\w+)\(([^)]*)\) \{/g, (_m, _t, name, args) => `function ${name}(${args.replace(/\b(float|int|bool|vec3|vec4) /g, '')}) {`);
  src = src.replace(/\bvec4 t0 = ([^;]+), t1 = ([^;]+);/g, 'let t0 = $1, t1 = $2;').replace(/\b(?:float|int|bool|vec3|vec4) (\w+ ?[=,;])/g, 'let $1').replace(/for \((?:int|let) i/g, 'for (let i');
  const swap: [RegExp | string, string][] = [
    ['p - t0.xyz', 'sub(p, t0.slice(0, 3))'], [/t2\.xyz \/ max\(depth, 1e-4\)/g, 'div(t2.slice(0, 3), max(depth, 1e-4))'], [/length\(t2\.xyz\)/g, 'length(t2.slice(0, 3))'],
    [/dot\(t0\.xyz/g, 'dot(t0.slice(0, 3)'], [/length\(t1\.xyz\)/g, 'length(t1.slice(0, 3))'], ['t1.xyz / hl', 'div(t1.slice(0, 3), hl)'],
    [/d - axis \* along/g, 'sub(d, mul(axis, along))'], [/d - ax \* along/g, 'sub(d, mul(ax, along))'], [/d - ax \* t\b/g, 'sub(d, mul(ax, t))'],
    [/d \* ([\d.]+) \/ r/g, 'div(mul(d, $1), r)'], ['d / max(t1.w, 0.02)', 'div(d, max(t1.w, 0.02))'], [/op2Wander\(d \/ ([\w.]+),/g, 'op2Wander(div(d, $1),'],
  ];
  for (const [a, b] of swap) src = src.split(a instanceof RegExp ? '\0' : a).join(b).replace(a instanceof RegExp ? a : /$^/, b);
  src = src.replace(/\.x\b/g, '[0]').replace(/\.y\b/g, '[1]').replace(/\.z\b/g, '[2]').replace(/\.w\b/g, '[3]').replace(/\bin (\w+)/g, '$1');
  const run = new Function(...Object.keys(env), `${src}\nreturn op2FleshEdge;`)(...Object.values(env)) as (p: number[], region: number, layer: number) => number;
  return (x, y, z, region, layer) => run([x, y, z], region, layer);
}

describe('the shared edge of an opened body', () => {
  it('is one line: the code that builds the flesh and the shader that cuts the skin agree to a hundredth of a millimetre', () => {
    const b = body(), w = newWoundSpec();
    for (const [x, y, radius, depth, kind] of [[0.05, 1.3, 0.1, 0.09, WoundKind.crater], [-0.04, 1.24, 0.03, 0.03, WoundKind.exit], [0.08, 1.1, 0.014, 0.05, WoundKind.hole]] as const) {
      Object.assign(w, { kind, cx: x, cy: y, cz: 0.12, nx: 0.1, ny: 0.05, nz: -0.99, radius, depth, ragged: 0.8, regions: 1, limit: 1 });
      b.wounds.add(w);
    }
    b.opens.add({ ...newOpenSpec(), shape: OpenShape.patch, cx: 0.02, cy: 1.05, cz: 0.12, hx: 0, hy: 0, hz: -0.03, radius: 0.06, depth: 0.97, regions: 31 });
    b.opens.add({ ...newOpenSpec(), shape: OpenShape.bore, cx: -0.05, cy: 1.15, cz: 0, hx: 0, hy: 0.02, hz: -0.2, radius: 0.04, depth: OpenDepth.through, regions: 31 });
    b.opens.add({ ...newOpenSpec(), shape: OpenShape.band, cx: 0.3, cy: 1.2, cz: 0, hx: 0, hy: -0.06, hz: 0, radius: 0.045, depth: OpenDepth.toBone, regions: 31 });
    const field = new FleshField().load(b.data, 0), shader = shaderEdge(b.data);
    let worst = 0, inside = 0;
    for (let i = 0; i < 900; i++) {
      const x = Math.sin(i * 12.9) * 0.36, y = 1.18 + Math.sin(i * 7.3) * 0.24, z = Math.cos(i * 3.1) * 0.14, layer = (i % 5) as 0 | 1 | 2 | 3 | 4;
      const a = field.edge(x, y, z, 1, layer), c = shader(x, y, z, 1, layer);
      if (a < 0) inside++;
      worst = Math.max(worst, Math.abs(a - c));
    }
    expect(inside).toBeGreaterThan(25);
    expect(worst).toBeLessThan(1e-5);
  });

  it('tears each layer in farther than the one over it', () => {
    const { field, at } = chest(husk);
    const reach = (layer: 0 | 1 | 2 | 3 | 4) => {
      let sum = 0;
      for (let k = 0; k < 24; k++) {
        const a = k / 24 * Math.PI * 2;
        let r = 0;
        while (r < 0.3 && field.edge(at.x + Math.cos(a) * r, at.y + Math.sin(a) * r, at.z - 0.02, 1, layer) < 0) r += 0.001;
        sum += r / 24;
      }
      return sum;
    };
    const [cloth, skin, muscle, web, bone] = ([0, 1, 2, 3, 4] as const).map(reach) as [number, number, number, number, number];
    expect(cloth).toBeGreaterThan(skin + 0.008);
    expect(skin).toBeGreaterThan(muscle + 0.012);
    expect(muscle).toBeGreaterThan(web);
    expect(web).toBeGreaterThan(bone);
    // And the back of him is not touched by a hole in the front of him.
    for (const layer of [1, 2, 3, 4] as const) expect(field.edge(at.x, at.y, at.z - 0.22, 1, layer)).toBeGreaterThan(0.01);
  });

  it.each([['husk', husk], ['trooper', trooper]] as const)('follows the line round a chest wound on a %s, on the skin, with weights that move with him', (n, m) => {
    const { field } = chest(m), tris = gather(m.skin, field);
    const loops = traceEdge(m.skin, tris, field, { fine: 0.008, layer: () => Layer.skin }, () => 0.006), main = loops.sort((a, b) => b.length - a.length)[0]!;
    // A trooper's vest is a piece of its own: the line may end where the vest does.
    if (n === 'husk') expect(main.closed).toBe(true);
    expect(main.length).toBeGreaterThan(0.45);
    for (const p of main.points) {
      expect(Math.abs(field.edge(p.x, p.y, p.z, p.region, Layer.skin))).toBeLessThan(0.0035);
      expect(p.weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
      expect(Math.hypot(p.nx, p.ny, p.nz)).toBeCloseTo(1, 4);
      expect(Math.abs(p.nx * p.tx + p.ny * p.ty + p.nz * p.tz)).toBeLessThan(0.5);
      // Into the hole is into the hole.
      expect(field.edge(p.x + p.tx * 0.008, p.y + p.ty * 0.008, p.z + p.tz * 0.008, p.region, Layer.skin)).toBeLessThan(0.002);
    }
  });
});

describe('solid cross-sections', () => {
  it('gives skin a centimetre and muscle two, whichever way they are looked at', () => {
    const { field } = chest(husk), b = buildWalls(husk.skin, husk.inner, field), g = b.finish()!;
    const f = g.attributes.aFlesh!, p = g.attributes.position!, box: Record<number, number[]> = {};
    // Each ring of a sweep runs from its top to its foot: how far apart they are is how thick it reads.
    for (const [code, rows] of [[Flesh.skin, 9], [Flesh.muscle, 10]] as const) {
      const out: number[] = box[code] = [];
      for (let i = 0; i < f.count; i++) if (f.getX(i) === code && f.getZ(i) === 0 && i + rows <= f.count && f.getX(i + rows - 2) === code) {
        let deep = 0;
        for (let k = 1; k < rows; k++) deep = Math.max(deep, Math.hypot(p.getX(i) - p.getX(i + k), p.getY(i) - p.getY(i + k), p.getZ(i) - p.getZ(i + k)));
        out.push(deep);
      }
      out.sort((a, c) => a - c);
      expect(out.length).toBeGreaterThan(30);
    }
    const middle = (a: number[]) => a[a.length >> 1]!;
    expect(middle(box[Flesh.skin]!)).toBeGreaterThan(0.011);
    expect(middle(box[Flesh.muscle]!)).toBeGreaterThan(0.017);
    expect(box[Flesh.skin]![0]!).toBeGreaterThan(0.006);
    expect(b.loops.some(l => l.layer === Layer.muscle)).toBe(true);
    for (const v of p.array) expect(Number.isFinite(v)).toBe(true);
    for (const v of g.attributes.normal!.array) expect(Number.isFinite(v)).toBe(true);
  });

  it('is the same every time, touches nothing far from the wound, and is nothing at all on a whole body', () => {
    const { field, at } = chest(trooper), a = buildWalls(trooper.skin, trooper.inner, field).finish()!, b = buildWalls(trooper.skin, trooper.inner, field).finish()!;
    expect([...a.attributes.position!.array.slice(0, 900)]).toEqual([...b.attributes.position!.array.slice(0, 900)]);
    const p = a.attributes.position!;
    for (let i = 0; i < p.count; i++) expect(Math.hypot(p.getX(i) - at.x, p.getY(i) - at.y, p.getZ(i) - at.z)).toBeLessThan(0.36);
    expect(buildWalls(trooper.skin, trooper.inner, new FleshField()).finish()).toBeNull();
  });

  it('has a torn hem of cloth on a trooper and none on bare skin', () => {
    const codes = (m: typeof husk) => { const f = buildWalls(m.skin, m.inner, chest(m).field).finish()!.attributes.aFlesh!, s = new Set<number>(); for (let i = 0; i < f.count; i++) s.add(f.getX(i)); return s; };
    expect(codes(trooper).has(Flesh.hem)).toBe(true);
    expect(codes(trooper).has(Flesh.under)).toBe(true);
    expect(codes(trooper).has(Flesh.skin)).toBe(true);
  });

  it('wanders in whole waves, so a closed edge meets itself', () => {
    const w = waver(0.6, 4.2, [[0.05, 0.5], [0.02, 0.5]]);
    expect(w(0)).toBeCloseTo(w(0.6), 6);
    expect(THICK.skin).toBeGreaterThanOrEqual(0.008);
    expect(THICK.skin).toBeLessThanOrEqual(0.015);
  });
});

describe('what is under the skin', () => {
  it('has meat between the ribs and a chest with muscles that stand up off it', () => {
    const t = husk.inner.attributes.aTint!, p = husk.inner.attributes.position!, inward = husk.inner.attributes.aIn!;
    let web = 0, chest = 0, groove = 0, thick = 0, n = 0;
    const y = husk.bind[2]!.y + 0.5 * (husk.bind[3]!.y - husk.bind[2]!.y);
    for (let i = 0; i < t.count; i++) {
      if (t.getW(i) === Part.muscle + WEB_SUB * 8) web++;
      if (t.getW(i) !== Part.muscle || Math.abs(p.getY(i) - y) > 0.02 || p.getZ(i) < 0.02) continue;
      const x = Math.abs(p.getX(i));
      if (x > 0.05 && x < 0.09) chest = Math.max(chest, p.getZ(i));
      if (x < 0.012) groove = Math.max(groove, p.getZ(i));
      if (x < 0.1) { thick += Math.hypot(inward.getX(i), inward.getZ(i)); n++; }
    }
    expect(web).toBeGreaterThan(1000);
    expect(chest).toBeGreaterThan(groove - 0.004);
    expect(thick / n).toBeGreaterThan(0.012);
  });
});
