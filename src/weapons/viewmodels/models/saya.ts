/**
 * The saya: the katana's sheath, for the execution scenes that draw from it or put the blade away (viewmodels/execution.ts,
 * prop `sheath`). Steel blade only: the energy blade has none.
 *
 * A curved scabbard of dark lacquer 0.90 m long, bowed to the blade's own curve so the blade slides along it without touching
 * its wall (katanaKit.ts `sheathLine`). An oval section 3.6 by 2.4 cm with flattened sides and bevelled steps; a steel collar
 * 1.2 cm long at the mouth, a steel cap 3 cm long at the far end, a cord knob 14 cm from the mouth with its cord bound round
 * the sheath. Three materials: lacquer, steel, cord. No glow, no maker's mark.
 *
 * Its space is the seated katana's, moved so the guard is the origin: a katana whose `guard` socket sits on this model's
 * `line` socket is in it to the guard. The blade's centre line from `KATANA.rootZ` bows up along a circle of `KATANA.bow`
 * metres; the sheath's centre line is that circle, from the mouth (just in front of the guard's spacer) to the cap.
 */
import * as THREE from 'three';
import type { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { Kind, type Finish, type Mesher } from '../kit/mesher';
import { circle, type V2 } from '../kit/shapes';
import { clamp, lerp } from '../../../core/math';
import { KATANA } from './sword';

/** Measures, metres. `mouth` is the arc distance of the mouth from the blade's root (it sits 4.5 mm in front of the guard). */
export const SAYA = {
  length: 0.9,
  /** Half width (across the flats, X) and half height (spine to edge, Y) of the body. */
  a: 0.012,
  b: 0.018,
  collar: 0.012,
  cap: 0.03,
  knob: 0.14,
  /** Arc distance from the mouth where one hand grips the middle of the sheath to carry it hilt-up. */
  carry: 0.3,
  mouth: -0.0035,
  /** The section's squareness: 2 is an ellipse; more flattens the sides toward a bevelled oval. */
  n: 2.4,
} as const;

/** Polished black lacquer: the smooth finish (satin), not the default one, whose cast pitting reads as crinkled hide. */
const LACQUER: Finish = { color: 0x10141b, rough: 0.12, metal: 0.05, wear: 0.15, kind: Kind.satin };
/** Dark brushed steel, a step lighter than the lacquer so the collar and cap read as metal fittings. */
const STEEL: Finish = { color: 0x5b6069, rough: 0.3, metal: 1, wear: 0.35, kind: Kind.brushed };
const CORD: Finish = { color: 0x6a1713, rough: 0.8, metal: 0, wear: 0, kind: Kind.fabric };

/** The blade root's Z in this space: the guard is the origin. */
const ROOT_Z = KATANA.rootZ - KATANA.guardZ;
const R = KATANA.bow;

/** Centre of the section `w` metres from the mouth, along the curve; `n` its up (toward the spine), `t` along, toward the cap. */
export function sayaFrame(w: number, c: THREE.Vector3, n?: THREE.Vector3, t?: THREE.Vector3): void {
  const s = w + SAYA.mouth;
  const a = s / R;
  c.set(0, R * (1 - Math.cos(a)), ROOT_Z - R * Math.sin(a));
  n?.set(0, Math.cos(a), Math.sin(a));
  t?.set(0, Math.sin(a), -Math.cos(a));
}

/** The section's half sizes `w` metres from the mouth: the body's, a little proud over the collar and the cap. */
export function sayaSize(w: number): [number, number] {
  // Just behind the collar the lacquer swells to take the blade's collar (habaki, 3.7 cm tall), then eases to the body.
  const swell = 1 - clamp((w - 0.036) / 0.034);
  return [SAYA.a + 0.0008 * swell, SAYA.b + 0.0016 * swell];
}

/** A point of the bevelled oval: `th` the angle round it from +X toward the spine. */
function oval(th: number, a: number, b: number, out: [number, number]): [number, number] {
  const c = Math.cos(th);
  const s = Math.sin(th);
  const e = 2 / SAYA.n;
  out[0] = a * Math.sign(c) * Math.abs(c) ** e;
  out[1] = b * Math.sign(s) * Math.abs(s) ** e;
  return out;
}

const _c = new THREE.Vector3();
const _n = new THREE.Vector3();
const _t = new THREE.Vector3();
const _o: [number, number] = [0, 0];

/**
 * One length of the sheath, `w0` to `w1` from the mouth: the oval swept along the curve, `grow` metres proud of the body's
 * size, its ends chamfered by `bevel`, each end closed by a face (a step where it meets the next length).
 */
function band(m: Mesher, w0: number, w1: number, grow: number, bevel: number, ends: { start?: boolean; end?: boolean; dome?: number } = {}): void {
  // Stations along it: close together at the chamfers, a few through the length for the curve.
  const ws: number[] = [];
  const ks: number[] = [];
  const body = Math.max(2, Math.ceil((w1 - w0) / 0.03));
  const dome = ends.dome ?? 0;
  const push = (w: number, k: number) => {
    ws.push(w);
    ks.push(k);
  };
  push(w0, 1);
  push(w0 + bevel * 0.3, 0.45);
  push(w0 + bevel, 0);
  const inner0 = w0 + bevel;
  const inner1 = w1 - (dome > 0 ? dome : bevel);
  for (let i = 1; i < body; i++) push(lerp(inner0, inner1, i / body), 0);
  if (dome > 0) {
    // A rounded end: the oval closes over `dome` metres.
    for (let i = 0; i <= 6; i++) push(inner1 + (dome * i) / 6, -i / 6);
  } else {
    push(w1 - bevel, 0);
    push(w1 - bevel * 0.3, 0.45);
    push(w1, 1);
  }
  const nv = ws.length - 1;
  const at = (u: number, j: number, out: THREE.Vector3) => {
    const w = ws[j]!;
    const k = ks[j]!;
    const [a0, b0] = sayaSize(w);
    let a = a0 + grow;
    let b = b0 + grow;
    if (k > 0) {
      a -= bevel * k;
      b -= bevel * k;
    } else if (k < 0) {
      const r = Math.sqrt(Math.max(0, 1 - k * k));
      a *= r;
      b *= r;
    }
    oval(u * Math.PI * 2, a, b, _o);
    sayaFrame(w, _c, _n);
    out.set(_o[0], _c.y + _n.y * _o[1], _c.z + _n.z * _o[1]);
  };
  m.surface(40, nv, (u, v, o) => at(u, Math.round(v * nv), o), { wrapU: true, flip: true, edge: (_u, v) => (Math.round(v * nv) <= 1 || Math.round(v * nv) >= nv - 1 ? 0.7 : 0) });
  const cap = (j: number, flip: boolean) =>
    m.surface(40, 3, (u, v, o) => {
      at(u, j, o);
      sayaFrame(ws[j]!, _c);
      o.lerp(_c, 1 - v);
    }, { wrapU: true, flip });
  if (ends.start) cap(0, true);
  if (ends.end && dome === 0) cap(nv, false);
}

/** The cord knob (kurikata) on the outer flat, its cord through it and bound twice round the sheath behind it. */
function knob(m: Mesher): void {
  const w = SAYA.knob;
  sayaFrame(w, _c, _n, _t);
  const [a] = sayaSize(w);
  const lift = Math.atan2(_t.y, -_t.z);
  // The knob, seen from above: a rounded lug standing off the flat, a slot through it for the cord.
  const lug: V2[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = (i / 16) * Math.PI;
    lug.push([-0.003 + Math.sin(t) * 0.0125, Math.cos(t) * 0.014]);
  }
  m.use(LACQUER);
  m.at([a, _c.y - 0.004, _c.z], [lift, 0, 0], () => m.top(lug, 0.013, { bevel: 0.0018, holes: [circle(0.0055, 0, 0.0031, 12)], smooth: 40 }));
  // The cord: through the slot, back along the flat and twice round the sheath, the two ends tucked under the turns.
  m.use(CORD);
  const r = 0.0026;
  const pts: [number, number, number][] = [];
  const onBody = (wAt: number, th: number, off: number): [number, number, number] => {
    sayaFrame(wAt, _c, _n);
    const [aa, bb] = sayaSize(wAt);
    oval(th, aa + off, bb + off, _o);
    return [_o[0], _c.y + _n.y * _o[1], _c.z + _n.z * _o[1]];
  };
  const hole = (dy: number): [number, number, number] => {
    sayaFrame(w, _c, _n);
    return [a + 0.0055, _c.y - 0.004 + dy, _c.z];
  };
  pts.push(onBody(w - 0.006, 0.5 * Math.PI, r));
  pts.push(hole(0.014));
  pts.push(hole(0));
  pts.push(hole(-0.014));
  // Down round the edge side and into the first turn.
  const turns = 2.2;
  const steps = 44;
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const th = -0.25 * Math.PI - f * turns * Math.PI * 2;
    pts.push(onBody(w + 0.022 + f * 0.018, th, r * (i === 0 ? 2.2 : 1)));
  }
  m.tube(pts, r, { seg: 8, samples: 160 });
  // The two ends, short tails laid along the flat toward the cap, each finished in a small knot.
  for (const side of [1, -1] as const) {
    const tail: [number, number, number][] = [];
    for (let i = 0; i <= 6; i++) {
      const f = i / 6;
      // Laid along the flat, drifting apart and curling a little toward the edge side.
      tail.push(onBody(w + 0.044 + f * 0.075, side * (0.12 + 0.1 * f) - 0.05 - 0.12 * f * f, r * 1.05));
    }
    m.tube(tail, r * 0.95, { seg: 8, samples: 24 });
    const end = tail[tail.length - 1]!;
    m.at(end, null, () => m.lathe([[0, 0.003], [0.0026, 0.0018], [0.0031, 0], [0.0026, -0.0018], [0, -0.003]], 10));
  }
}

function buildSaya(m: Mesher): void {
  const L = SAYA.length;
  // The body: lacquer from behind the collar to the cap.
  m.use(LACQUER);
  band(m, SAYA.collar - 0.0006, L - SAYA.cap + 0.0006, 0, 0.0009, { start: true, end: true });
  // The collar at the mouth, steel, standing a little proud of the lacquer, its face the mouth.
  m.use(STEEL);
  band(m, 0, SAYA.collar, 0.0009, 0.0011, { start: true, end: true });
  // The cap, steel, its end rounded over.
  band(m, L - SAYA.cap, L, 0.0007, 0.0011, { start: true, dome: 0.009 });
  // The mouth: a dark slot the blade's section fits, just proud of the collar's face.
  sayaFrame(0, _c, _n);
  const tilt = Math.atan2(_n.z, _n.y);
  const slot: V2[] = [];
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * Math.PI * 2;
    slot.push([Math.cos(t) * 0.0052, Math.sin(t) * 0.0182]);
  }
  // The inside of the mouth: the same lacquer, unlit by anything but the opening.
  m.use({ ...LACQUER, color: 0x040509, rough: 0.7, kind: Kind.plain });
  m.at([0, _c.y, _c.z + 0.0004], [-tilt, 0, 0], () => m.front(slot, 0.0006, { bevel: 0.0002 }));
  knob(m);
}

/**
 * The sheath. Sockets: `line`, the frame a seated katana's `guard` socket sits on (-Z down the sheath toward its point, -Y
 * its edge side); `mouth`, a left hand ringed round it just behind the collar, thumb toward the mouth to push the guard;
 * `carryR` and `carryL`, right and left hands gripping the middle of the sheath (`SAYA.carry`) with thumbs toward the hilt
 * so one hand carries it hilt-up while the other hand takes a wall, ledge, floor or off-hand device.
 */
export function buildSheath(kit: Kit): Model {
  const m = kit.mesher();
  m.part('saya', [0, 0, 0], () => buildSaya(m));
  const model = new Model(m, kit.mats);
  // The katana's guard socket in the katana is (0, 0, guardZ) turned by the chord's tilt; here the guard is the origin.
  model.socket('line', [0, 0, 0], [KATANA.chordTilt, 0, 0]);
  sayaFrame(0.05, _c, _n);
  model.grasp('mouth', [SAYA.a + 0.0012, _c.y - 0.001, _c.z], [-0.95, 0.32, 0], [-0.32, -0.95, 0]);
  sayaFrame(SAYA.carry, _c, _n, _t);
  const [carryA] = sayaSize(SAYA.carry);
  // Right palm on +X flat (pinky toward cap `+t`, thumb toward hilt `-t`), fingers wrapping inward round the spine (`+n`).
  model.hand('carryR', [carryA + 0.0014, _c.y, _c.z], [_t.x, _t.y, _t.z], [-0.32, 0.95 * _n.y, 0.95 * _n.z]);
  // Left palm on -X flat (thumb toward hilt `-t`, pinky toward cap `+t`), fingers wrapping inward round the spine (`+n`).
  model.hand('carryL', [-(carryA + 0.0014), _c.y, _c.z], [-_t.x, -_t.y, -_t.z], [0.32, 0.95 * _n.y, 0.95 * _n.z]);
  return model;
}
