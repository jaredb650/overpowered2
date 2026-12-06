/**
 * The Tachi: a long curved blade, because a weapon with no ammo has to earn its slot by looking dangerous. Shinogi
 * cross-section with crisp facets, a fuller, a temper line in the shader, ray-skin hilt under real diamond wrap.
 * The blade lies along -Z with the edge on -Y, and the origin is the middle of the hilt.
 *
 * The model and `swordDef` live here. The moves are in swordClip.ts, the guard and the block reaction in swordGuard.ts, and
 * the swing trail, the deflect fans and the glints in swordSmear.ts.
 *
 * The energy blade (weapons/mods.ts `swordEnergy`) is part `energy`, in place of the steel sword (`steel`): an emitter hilt on
 * the tsuka's line, so the hands hold it as they hold the katana, and a curved blade of light in part `beam`, a white core and
 * an added halo round it that flicker. It ignites out of the emitter on the draw, and leaves a trail of light on a swing.
 */
import * as THREE from 'three';
import { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { F } from '../kit/finishes';
import { Kind, type Finish, type Mesher } from '../kit/mesher';
import { circle, type V2 } from '../kit/shapes';
import { rivet } from '../kit/details';
import { clamp, lerp } from '../../../core/math';
import { outCubic } from '../curves';
import type { Anim, ViewDef } from '../def';
import { HANDS } from '../poses';
import { clip, resetClip, REST } from './swordClip';
import { bindGuardSmear } from './swordGuard';
import { ENERGY_TRAIL, STEEL_TRAIL, SwordSmear } from './swordSmear';

const GUARD_Z = -0.112;
const BLADE_LEN = 0.86;
const TIP_START = 0.8;
const POMMEL_Z = 0.158;
const BLADE: Finish = { color: 0xb0b4ba, rough: 0.2, metal: 1, wear: 1, heat: 1, kind: Kind.blade };

/** Curve of the blade: the back rises toward the tip, so the edge sits on the outside of the bow. */
const sori = (s: number) => 0.03 * s * s;
const halfHeight = (s: number) => lerp(0.0162, 0.0118, s / BLADE_LEN);
const thick = (s: number) => lerp(0.0042, 0.0024, s / BLADE_LEN);

function spineY(s: number): number {
  return sori(s) + halfHeight(s);
}

function edgeY(s: number): number {
  const base = sori(s) - halfHeight(s);
  if (s <= TIP_START) return base;
  // The point: the edge sweeps up to meet the back in one long arc.
  const t = (s - TIP_START) / (BLADE_LEN - TIP_START);
  return lerp(base, spineY(BLADE_LEN), 1 - Math.sqrt(1 - t * t));
}

function blade(m: Mesher): void {
  m.use(BLADE);
  const nv = 56;
  const at = (v: number) => {
    const t = v * v * 0.16 + v * 0.84;
    return t * BLADE_LEN;
  };
  const taper = (s: number) => (s < TIP_START ? 1 : 1 - ((s - TIP_START) / (BLADE_LEN - TIP_START)) ** 2 * 0.98);
  const ridge = (s: number) => lerp(spineY(s), edgeY(s), 0.32);
  for (const side of [-1, 1] as const) {
    // Ji: ridge line down to the edge. Flat, polished, where the temper line lives.
    m.surface(4, nv, (u, v, o) => {
      const s = at(v);
      o.set(side * thick(s) * taper(s) * (1 - u) ** 1.25, lerp(ridge(s), edgeY(s), u), GUARD_Z - 0.008 - s);
    }, { flip: side < 0, edge: u => 0.32 + 0.68 * u });
    // Shinogi-ji: ridge line up to the back, with a fuller run along most of it.
    m.surface(6, nv, (u, v, o) => {
      const s = at(v);
      const groove = s < TIP_START - 0.1 ? Math.sin(u * Math.PI) ** 2 * 0.52 * clamp(s / 0.03) : 0;
      o.set(side * thick(s) * taper(s) * lerp(1, 0.62, u) * (1 - groove), lerp(ridge(s), spineY(s) - halfHeight(s) * 0.16, u), GUARD_Z - 0.008 - s);
    }, { flip: side > 0, edge: u => 0.32 * (1 - u) });
    // Mune: the roof of the back.
    m.surface(1, nv, (u, v, o) => {
      const s = at(v);
      o.set(side * thick(s) * taper(s) * 0.62 * (1 - u), lerp(spineY(s) - halfHeight(s) * 0.16, spineY(s), u), GUARD_Z - 0.008 - s);
    }, { flip: side > 0, edge: () => 0 });
  }
}

function hilt(m: Mesher): void {
  const zs = GUARD_Z + 0.012;
  const ze = POMMEL_Z - 0.012;
  const a = 0.0142;
  const b = 0.0176;
  const ellipse = (k: number): V2[] => {
    const out: [number, number][] = [];
    for (let i = 0; i < 24; i++) out.push([Math.cos((i / 24) * Math.PI * 2) * a * k, Math.sin((i / 24) * Math.PI * 2) * b * k]);
    return out;
  };
  // Pale ray skin under the wrap, so the diamonds of the binding read.
  m.use({ color: 0xc8c2b0, rough: 0.6, metal: 0, wear: 0.1, kind: Kind.stipple });
  m.at([0, 0, (zs + ze) / 2], null, () => m.front(ellipse(0.97), ze - zs, { bevel: 0.0006, smooth: 50 }));
  // The binding: flat cord crossing from side to side, one over the other.
  m.use({ color: 0x1b1d22, rough: 0.72, metal: 0, wear: 0, kind: Kind.fabric });
  const pitch = 0.0272;
  const n = Math.floor((ze - zs) / pitch);
  const band = 0.0052;
  for (let i = 0; i < n; i++) {
    const z0 = zs + 0.004 + i * pitch;
    for (const dir of [-1, 1] as const) {
      for (const face of [0, Math.PI] as const) {
        m.surface(2, 10, (u, v, o) => {
          const ang = face + v * Math.PI;
          const lift = 0.0009 + 0.0009 * Math.sin(u * Math.PI);
          const rise = dir > 0 ? v : 1 - v;
          o.set(Math.cos(ang) * (a + lift), Math.sin(ang) * (b + lift), z0 + rise * pitch + (u - 0.5) * band * 2);
        }, { flip: true });
      }
    }
  }
  // Fuchi, kashira and the peg through the tang.
  m.use(F.blued);
  m.at([0, 0, zs - 0.006], null, () => m.front(ellipse(1.09), 0.016, { bevel: 0.0012, smooth: 50 }));
  m.at([0, 0, ze + 0.008], null, () => m.front(ellipse(1.1), 0.022, { bevel: 0.002, smooth: 50 }));
  m.use(F.brass);
  m.at([0, 0, POMMEL_Z + 0.0015], null, () => m.lathe([[0.008, 0.0015, 0], [0.008, -0.002], [0, -0.002, 0]].reverse() as never, 16));
  m.mirror(() => m.at([0.0165, 0, -0.03], [0, Math.PI / 2, 0], () => rivet(m, 0.0022, F.brass)));
  // Red cord through the pommel, for the sake of the silhouette.
  m.use({ color: 0x8a1712, rough: 0.7, metal: 0, wear: 0, kind: Kind.fabric });
  m.tube([[0.004, -0.012, POMMEL_Z + 0.002], [0.016, -0.03, POMMEL_Z + 0.022], [0.012, -0.06, POMMEL_Z + 0.026], [0.018, -0.082, POMMEL_Z + 0.014]], 0.0016, { seg: 6, samples: 18 });
}

function guard(m: Mesher): void {
  // Tsuba: a pierced steel disc. Thin spacers and a brass collar seat it on the blade.
  const out = curveDisc();
  const holes: V2[][] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    holes.push(circle(Math.cos(a) * 0.0285, Math.sin(a) * 0.0285, 0.0062, 12));
  }
  m.use(F.steelDark);
  m.at([0, 0, GUARD_Z], null, () => m.front(out, 0.0056, { bevel: 0.0012, holes, smooth: 40 }));
  m.use(F.brass);
  m.at([0, 0, GUARD_Z - 0.0035], null, () => m.front(ellipseRect(0.0048, 0.019), 0.0018, { bevel: 0.0004 }));
  m.at([0, 0, GUARD_Z + 0.0036], null, () => m.front(ellipseRect(0.0115, 0.0185), 0.0016, { bevel: 0.0004 }));
  m.at([0, sori(0.012), GUARD_Z - 0.019], null, () => m.front(ellipseRect(0.0056, 0.0185), 0.029, { bevel: 0.0007, smooth: 40 }));
}

function ellipseRect(a: number, b: number): V2[] {
  const out: [number, number][] = [];
  for (let i = 0; i < 16; i++) out.push([Math.cos((i / 16) * Math.PI * 2) * a, Math.sin((i / 16) * Math.PI * 2) * b]);
  return out;
}

function curveDisc(): V2[] {
  const out: [number, number][] = [];
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const r = 0.041 + 0.0014 * Math.cos(a * 4);
    out.push([Math.cos(a) * r * 0.94, Math.sin(a) * r]);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The energy blade
// ---------------------------------------------------------------------------------------------

/** Where the light leaves the emitter, and how far it runs: to the steel blade's tip. */
const EMIT_Z = GUARD_Z - 0.034;
const BEAM_LEN = BLADE_LEN - 0.03;
/** The beam's curve, its core's half height and half thickness, and the halo's, by meters out of the emitter. */
const beamY = (s: number) => sori(s + 0.03);
const beamTaper = (s: number) => (s < BEAM_LEN * 0.88 ? 1 : Math.sqrt(Math.max(0, 1 - ((s - BEAM_LEN * 0.88) / (BEAM_LEN * 0.12)) ** 2)));
const CORE = { h: 0.0105, t: 0.0024 } as const;
const HALO = { h: 0.03, t: 0.025 } as const;
/** Linear colour of the halo, past 1 for the bloom, and of the core glow and the trim. */
const HALO_COLOR = [0.2, 0.95, 4.2] as const;
const GLOWS = { core: [0xc8f4ff, 6], trim: [0x4fd4ff, 3.5] } as const;
/** The hilt's gunmetal: a machined body that has not been dropped yet, so little chipped edge. */
const GUNMETAL: Finish = { color: 0x2c3036, rough: 0.38, metal: 0.7, wear: 0.12 };

/** An oval of half widths `a`, `b`. */
function oval(a: number, b: number, n = 24): V2[] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) out.push([Math.cos((i / n) * Math.PI * 2) * a, Math.sin((i / n) * Math.PI * 2) * b]);
  return out;
}

/** The emitter hilt: a ribbed grip on the tsuka's oval, a vented shroud where the tsuba was, a slot the light leaves by. */
function emitterHilt(m: Mesher): void {
  const zs = GUARD_Z + 0.012;
  const ze = POMMEL_Z - 0.012;
  const a = 0.0142;
  const b = 0.0176;
  // The body under the grip, gunmetal.
  m.use(GUNMETAL);
  m.at([0, 0, (zs + ze) / 2], null, () => m.front(oval(a * 0.93, b * 0.93), ze - zs, { bevel: 0.0005, smooth: 50 }));
  // Rubber rings: where the fingers go.
  m.use(F.rubber);
  const pitch = 0.031;
  const n = Math.floor((ze - zs - 0.02) / pitch);
  for (let i = 0; i < n; i++) m.at([0, 0, zs + 0.022 + i * pitch], null, () => m.front(oval(a, b), 0.022, { bevel: 0.0018, smooth: 50 }));
  // A collar each end, brushed, and the pommel cap.
  m.use(F.steel);
  m.at([0, 0, zs - 0.002], null, () => m.front(oval(a * 1.12, b * 1.1), 0.012, { bevel: 0.0014, smooth: 50 }));
  m.at([0, 0, ze + 0.004], null, () => m.front(oval(a * 1.1, b * 1.08), 0.014, { bevel: 0.0014, smooth: 50 }));
  m.use(F.blued);
  m.at([0, 0, ze + 0.018], null, () => m.front(oval(a * 1.02, b * 1.0), 0.016, { bevel: 0.003, smooth: 50 }));
  // The cell's charge, a thin line round the pommel.
  m.glow('trim', () => m.at([0, 0, ze + 0.0105], null, () => m.front(oval(a * 1.035, b * 1.025), 0.0014, { bevel: 0.0002, smooth: 50 })));
  // The switch on the spine, by the right thumb, and its light.
  m.use(F.steelDark);
  m.at([0, b * 0.93 + 0.0012, GUARD_Z + 0.042], null, () => m.box(0.0075, 0.004, 0.016, 0.0012));
  m.glow('trim', () => m.at([0, b * 0.93 + 0.0006, GUARD_Z + 0.056], null, () => m.box(0.0028, 0.0022, 0.0028, 0.0006)));

  // The shroud where the tsuba was: a heavy oval with vents through it and fins down each side.
  const vents: V2[][] = [];
  for (let i = 0; i < 6; i++) {
    const t = (i / 6) * Math.PI * 2 + Math.PI / 6;
    vents.push(circle(Math.cos(t) * 0.0215, Math.sin(t) * 0.025, 0.0028, 10));
  }
  m.use(F.blued);
  m.at([0, 0, GUARD_Z + 0.002], null, () => m.front(oval(0.0285, 0.0335, 32), 0.012, { bevel: 0.0022, holes: vents, smooth: 40 }));
  m.use(F.steel);
  m.at([0, 0, GUARD_Z - 0.0065], null, () => m.front(oval(0.0235, 0.028, 32), 0.006, { bevel: 0.0012, smooth: 40 }));
  m.use(GUNMETAL);
  m.mirror(() => m.at([0.026, 0, GUARD_Z + 0.004], null, () => m.box(0.005, 0.03, 0.03, 0.0016)));
  m.glow('trim', () => m.mirror(() => m.at([0.0287, 0, GUARD_Z + 0.004], null, () => m.box(0.0008, 0.018, 0.0012, 0.0002))));
  // The emitter: a tapered block with the slot in its face, and the light inside the slot.
  m.use(F.steel);
  m.at([0, beamY(0) * 0.5, GUARD_Z - 0.019], null, () => m.front(ellipseRect(0.0105, 0.021), 0.02, { bevel: 0.0024, holes: [ellipseRect(0.0042, 0.0135)], smooth: 40 }));
  m.use(F.black);
  m.at([0, beamY(0) * 0.5, GUARD_Z - 0.016], null, () => m.front(ellipseRect(0.0046, 0.014), 0.014, { bevel: 0.0003 }));
  m.glow('core', () => m.at([0, beamY(0) * 0.5, EMIT_Z + 0.006], null, () => m.front(ellipseRect(0.0038, 0.0128), 0.002, { bevel: 0.0003 })));
}

/** The core of the beam: a flat curved lens of light, the katana's curve, to a point. Its own part, so it can ignite. */
function beamCore(m: Mesher): void {
  m.glow('core', () => m.surface(12, 48, (u, v, o) => {
    const s = v * BEAM_LEN;
    const ang = u * Math.PI * 2;
    const k = beamTaper(s);
    o.set(Math.cos(ang) * CORE.t * k, beamY(s) + Math.sin(ang) * CORE.h * k, -s);
  }, { wrapU: true }));
}

/** The halo round the core: brightest where it faces the eye and gone at its silhouette, added over whatever is behind it. */
function beamHalo(): THREE.Mesh {
  const nu = 16;
  const nv = 40;
  const pos: number[] = [];
  const nrm: number[] = [];
  const along: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= nv; j++) {
    const s = (j / nv) * (BEAM_LEN + 0.012);
    const k = beamTaper(Math.min(s, BEAM_LEN));
    for (let i = 0; i <= nu; i++) {
      const ang = (i / nu) * Math.PI * 2;
      const c = Math.cos(ang);
      const sn = Math.sin(ang);
      pos.push(c * HALO.t * (0.5 + 0.5 * k), beamY(s) + sn * HALO.h * (0.4 + 0.6 * k), -s + 0.006);
      nrm.push(c * HALO.h, sn * HALO.t, 0);
      along.push(j / nv);
    }
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i;
    idx.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Vector3(...HALO_COLOR) }, uPower: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float aAlong;
      varying float vFace;
      varying float vAlong;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vFace = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
        vAlong = aAlong;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uPower;
      varying float vFace;
      varying float vAlong;
      void main() {
        float a = pow(vFace, 3.0) * smoothstep(0.0, 0.03, vAlong) * (1.0 - smoothstep(0.93, 1.0, vAlong));
        gl_FragColor = vec4(uColor * a * uPower, 1.0);
      }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.FrontSide,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'halo';
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  return mesh;
}

function buildSword(kit: Kit): Model {
  const m = kit.mesher();
  m.part('steel', [0, 0, 0], () => {
    blade(m);
    hilt(m);
    guard(m);
  });
  m.part('energy', [0, 0, 0], () => {
    emitterHilt(m);
    m.part('beam', [0, 0, EMIT_Z], () => beamCore(m));
  });
  const model = new Model(m, kit.mats, { glows: GLOWS });
  model.parts.beam!.add(beamHalo());
  // The core is a thin shell of light: seen from inside as well, its winding cannot hide it.
  model.glows.core!.side = THREE.DoubleSide;
  model.socket('muzzle', [0, spineY(BLADE_LEN), GUARD_Z - BLADE_LEN]);
  model.hand('gripR', [0.0158, 0, -0.052], [0, 0, 1], [-0.32, -0.95, 0]);
  // Both palms on the same side of the hilt and both thumbs toward the blade; the fingers wrap it the opposite way.
  model.grasp('gripL', [0.0158, 0, 0.098], [-0.95, 0.32, 0], [0.32, 0.95, 0]);
  return model;
}

/** The energy blade alive in hand: it ignites out of the emitter on the draw, flickers, and burns brighter through a swing. */
function energize(model: Model, smear: SwordSmear, clock: { t: number }, a: Anim): void {
  if (!smear.group.parent && model.root.parent) model.root.parent.add(smear.group);
  clock.t = a.time;
  if (!a.mods?.has('swordEnergy')) {
    smear.follow(STEEL_TRAIL);
    return;
  }
  smear.follow(ENERGY_TRAIL);
  const beam = model.parts.beam!;
  // A beam sunk into a body (a.sink) is shortened by the same length.
  beam.scale.z = Math.max(0.02, outCubic(clamp(a.draw)) * clamp(1 - a.sink / BEAM_LEN));
  const t = a.time;
  const swinging = a.swing && a.swing !== 'windup' && a.swingP < 1 ? 1 : 0;
  const f = (1 + 0.05 * Math.sin(t * 61) + 0.035 * Math.sin(t * 147 + 1.3) + (Math.random() - 0.5) * 0.05) * (1 + 0.2 * swinging + 0.5 * a.bladeHeat);
  const core = model.glows.core;
  if (core) core.color.copy(core.userData.base as THREE.Color).multiplyScalar(f);
  const halo = beam.getObjectByName('halo') as THREE.Mesh | undefined;
  if (halo) (halo.material as THREE.ShaderMaterial).uniforms.uPower!.value = f;
}

export function swordDef(kit: Kit): ViewDef {
  resetClip();
  const model = buildSword(kit);
  const clock = { t: 0 };
  const smear = new SwordSmear([
    // The energy blade's beam first: shown, it is the one in hand.
    { obj: model.parts.beam!, root: new THREE.Vector3(0, beamY(0.12), -0.12), tip: new THREE.Vector3(0, beamY(BEAM_LEN * 0.97), -BEAM_LEN * 0.97) },
    // The steel blade: 10 cm out from the guard to the tip, along the middle of the blade.
    { obj: model.parts.steel!, root: new THREE.Vector3(0, sori(0.1), GUARD_Z - 0.008 - 0.1), tip: new THREE.Vector3(0, sori(BLADE_LEN * 0.97), GUARD_Z - 0.008 - BLADE_LEN * 0.97) },
  ], clock);
  // The guard's deflect fans and glints draw through the same smear (one scene hook, no frame of lag).
  bindGuardSmear(model, smear, clock);
  return {
    id: 'sword',
    model,
    pos: [REST[0], REST[1], REST[2]],
    rot: [REST[3], REST[4], REST[5]],
    recoil: { back: 0, lift: 0, pitch: 0, yaw: 0, roll: 0, omega: 40, zeta: 0.7 },
    right: { socket: 'gripR', pose: HANDS.hilt },
    left: { socket: 'gripL', pose: HANDS.hilt },
    mods: { swordEnergy: { part: 'energy', hides: 'steel' } },
    bladeTip: GUARD_Z - 0.008 - BLADE_LEN,
    // After a contact (Rig.contact) the swing slows to this share of its speed for this many ms, then catches up and ends on
    // time. The plan's first numbers (docs/proposals/katana-animation.md, section 2); the swings job tunes them.
    drag: { flesh: [0.33, 40], kill: [0.33, 55], hard: [0.25, 70] },
    animate: a => {
      clip(a);
      energize(model, smear, clock, a);
    },
  };
}

