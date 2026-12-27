/**
 * Field dressings on a body (docs/notes/troop-variants.md, "The Combat Medic"): a taped patch over one clean hole, gauze wound round a
 * limb, the chest, the belly or the head for anything worse (a round that went right through, several holes, a cut, a blast), and a
 * tied-off stump. A neck is never wrapped, only patched. They stay on him for the rest of his life, and go with a limb that comes off.
 *
 * The blood that has come through says how bad it was, in four sizes (`stainOf`): a spot on a graze, half the wrap on a ruined leg.
 *
 * What he wears is a few numbers (`Dressings`): a bit for each bone that is wrapped (its index in the rig) and `TIED` for the stumps,
 * whichever they are, two bits a bone for the size of its stain, and one number a patch (`packPatch`). A co-op guest needs nothing else. Each wrap is fitted once to each kind of
 * body from its own skin and shared after that; a patch is cut to the skin where its hole is.
 */
import * as THREE from 'three';
import type { CharacterInstance } from '../core/contracts';
import { HumanoidBone as B, type RigDef } from './rig';

/** The left foot's bit, which nobody wraps: his stumps are tied off. */
export const TIED = 1 << B.footL;

/** Where a wrap goes on a bone: along the way to the next bone, as shares of its length, or metres up from it for the trunk and head. */
interface Wrap { readonly to?: number; readonly from: number; readonly till: number; readonly turns: number; readonly blood: number }
const LIMB = (to: number, from: number, till: number, blood: number, turns = 4): Wrap => ({ to, from, till, turns, blood });
/** `blood`: the angle, in turns round the bone from his front toward his left, at which it soaked through. */
const WRAPS: Partial<Record<number, Wrap>> = {
  [B.head]: { from: 0.12, till: 0.172, turns: 3, blood: 0.1 },
  [B.chest]: { from: -0.02, till: 0.1, turns: 5, blood: 0.05 },
  [B.spine]: { from: -0.02, till: 0.1, turns: 5, blood: -0.05 },
  [B.hips]: { from: -0.05, till: 0.05, turns: 4, blood: 0.08 },
  [B.upperArmL]: LIMB(B.foreArmL, 0.42, 0.82, 0.2), [B.upperArmR]: LIMB(B.foreArmR, 0.42, 0.82, -0.2),
  [B.foreArmL]: LIMB(B.handL, 0.2, 0.72, 0.18), [B.foreArmR]: LIMB(B.handR, 0.2, 0.72, -0.18),
  [B.handL]: { from: -0.075, till: -0.02, turns: 3, blood: 0.1 }, [B.handR]: { from: -0.075, till: -0.02, turns: 3, blood: -0.1 },
  [B.thighL]: LIMB(B.shinL, 0.34, 0.66, 0.08, 5), [B.thighR]: LIMB(B.shinR, 0.34, 0.66, -0.08, 5),
  [B.shinL]: LIMB(B.footL, 0.2, 0.62, 0.1, 5), [B.shinR]: LIMB(B.footR, 0.2, 0.62, -0.1, 5),
};
/** Which way a bone runs that is patched and never wrapped. */
const NECK: Wrap = { from: 0, till: 0.08, turns: 0, blood: 0 };
/** Every bone that can be wrapped, as a mask. */
export const WRAPPABLE = Object.keys(WRAPS).reduce((m, k) => m | (1 << Number(k)), 0);

/** The bit of the bone a wound of `zone` on that side is wrapped round. A neck has none (`packPatch`). */
export function wrapFor(zone: string, side: number): number {
  const left = side > 0;
  switch (zone) {
    case 'thigh': case 'innerThigh': return 1 << (left ? B.thighL : B.thighR);
    case 'hand': return 1 << (left ? B.handL : B.handR);
    case 'arm': return 1 << (left ? B.foreArmL : B.foreArmR);
    case 'shoulder': return 1 << (left ? B.upperArmL : B.upperArmR);
    case 'gut': case 'spine': return 1 << B.spine;
    case 'pelvis': return 1 << B.hips;
    case 'head': return 1 << B.head;
    default: return 1 << B.chest;
  }
}

/** Radius in metres of the blood that comes through a dressing, by how bad the wound was. */
const STAINS = [0.014, 0.025, 0.041, 0.066] as const;
/** `severity`: the share of his health it took. `bleed`: shares of his health a second. */
export const stainOf = (severity: number, bleed: number): number =>
  Math.min(3, (severity < 0.14 ? 0 : severity < 0.3 ? 1 : severity < 0.55 ? 2 : 3) + (bleed >= 0.05 ? 1 : 0));

/** Everything a man has on. `Enemy` is one of these. */
export interface Dressings {
  readonly bandages: number;
  /** Two bits a bone: the size of the stain on its wrap. */
  readonly soaks: number;
  readonly patches: readonly number[];
}
export const soakAt = (soaks: number, bone: number): number => (soaks >>> (bone * 2)) & 3;

const SIDES = 24;
/** The loose end and the tuck: gauze stands this far off the cloth at its edges and between. */
const THICK = 0.0065;
const gauze = new THREE.Color(0.62, 0.6, 0.53);
const soaked = new THREE.Color(0.24, 0.012, 0.01);
const tape = new THREE.Color(0.7, 0.66, 0.55);
const strapped = new THREE.Color(0.03, 0.032, 0.036);
const _c = new THREE.Color();

let material: THREE.MeshStandardMaterial | null = null;
/** One material for every dressing: the weave is a small tile made here, the colour and the blood are on the vertices. */
function cloth(patch?: StumpPlace['patch']): THREE.MeshStandardMaterial {
  if (material) return material;
  const n = 64, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    // Over and under, with a thread missing here and there.
    const weave = 0.74 + 0.26 * Math.abs(Math.sin((x / n) * Math.PI * 16) * Math.sin((y / n) * Math.PI * 16));
    const wear = 0.93 + 0.07 * Math.sin(x * 1.7 + y * 0.6) * Math.cos(y * 2.3 - x * 0.4);
    const v = Math.round(255 * Math.min(1, weave * wear));
    data.set([v, v, v, 255], (y * n + x) * 4);
  }
  const map = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  material = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.92, metalness: 0 });
  material.name = 'bandage';
  // The game's own light, or it is drawn black (render/materials).
  if (patch) material = patch(material);
  return material;
}

/** Bone origins in the bind pose. Bind rotations are identity, so a rest position is a sum of offsets. */
function bindOf(rig: RigDef, bone: number, out: THREE.Vector3): THREE.Vector3 {
  out.set(0, 0, 0);
  for (let b = bone; b >= 0; b = rig.bones[b]!.parent) {
    const o = rig.bones[b]!.offset;
    out.x += o[0];
    out.y += o[1];
    out.z += o[2];
  }
  return out;
}

const _origin = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _u = new THREE.Vector3();
const _w = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();

interface Frame { from: number; till: number }

/** `_axis` down the wrap, `_u` to his front and `_w` to his left across it, `_origin` the bone; the span in metres. */
function frameOf(rig: RigDef, bone: number, wrap: Wrap): Frame {
  bindOf(rig, bone, _origin);
  const scale = rig.height / 1.85;
  let length = scale;
  if (wrap.to !== undefined) {
    const o = rig.bones[wrap.to]!.offset;
    _axis.set(o[0], o[1], o[2]);
    length = _axis.length();
    _axis.normalize();
  } else _axis.set(0, 1, 0);
  if (bone === B.handL || bone === B.handR) {
    // The palm: on down the way the forearm points.
    const o = rig.bones[bone]!.offset;
    _axis.set(-o[0], -o[1], -o[2]).normalize();
  }
  _w.set(1, 0, 0);
  _u.set(0, 0, 1).addScaledVector(_axis, -_axis.z).normalize();
  _w.crossVectors(_axis, _u).normalize();
  if (_w.x < 0) _w.negate();
  return { from: wrap.from * length, till: wrap.till * length };
}

/** How far out the skin is round the bone, `SIDES` ways, over the span: read off his own mesh. */
function girth(char: CharacterInstance, bone: number, span: Frame): Float32Array | null {
  const geo = (char.mesh as THREE.Mesh | undefined)?.geometry;
  const pos = geo?.getAttribute('position'), si = geo?.getAttribute('skinIndex'), sw = geo?.getAttribute('skinWeight');
  if (!pos || !si || !sw) return null;
  const trunk = bone <= B.head;
  // Only skin that is this bone's, or on a forearm and a shin the bone's above: never the arm beside the ribs or a coat over the thigh.
  const above = bone === B.foreArmL || bone === B.foreArmR || bone === B.shinL || bone === B.shinR ? char.rig.bones[bone]!.parent : bone;
  const out = new Float32Array(SIDES);
  const pad = 0.02;
  const wide: number[] = [], fore: number[] = [], back: number[] = [];
  const shoulder = Math.abs(char.rig.bones[B.upperArmL]!.offset[0]) * 0.92;
  for (let i = 0; i < pos.count; i++) {
    _p.fromBufferAttribute(pos, i).sub(_origin);
    const along = _p.dot(_axis);
    if (along < span.from - pad || along > span.till + pad) continue;
    let own = 0;
    for (let k = 0; k < 4; k++) {
      const b = si.getComponent(i, k);
      if (b === bone || b === above || (trunk && b <= B.head)) own += sw.getComponent(i, k);
    }
    if (own < 0.55) continue;
    _p.addScaledVector(_axis, -along);
    if (trunk) {
      const x = Math.abs(_p.dot(_w)), z = _p.dot(_u);
      if (x > shoulder) continue;
      if (Math.abs(z) < 0.07) wide.push(x);
      if (x < 0.07) (z > 0 ? fore : back).push(Math.abs(z));
      continue;
    }
    const r = _p.length();
    const at = Math.atan2(_p.dot(_w), _p.dot(_u)) / (Math.PI * 2);
    const k = ((Math.round(at * SIDES) % SIDES) + SIDES) % SIDES;
    if (r > out[k]!) out[k] = r;
  }
  if (trunk) {
    // The trunk and the head are an oval, over the vest and the pouches where it can be seen: a pack on his back or a mask on his face
    // is not followed round, and nothing hangs loose.
    const most = (list: number[]): number => (list.length ? list.sort((m, n) => m - n)[Math.floor((list.length - 1) * (bone === B.head ? 0.86 : 0.97))]! : 0);
    const rx = most(wide), rf = most(fore), rb = Math.min(most(back), rf * 1.12);
    if (!(rx > 0) || !(rf > 0)) return null;
    for (let k = 0; k < SIDES; k++) {
      const a = (k / SIDES) * Math.PI * 2, c = Math.abs(Math.cos(a)), n = Math.abs(Math.sin(a));
      const rz = Math.cos(a) >= 0 ? rf : Math.max(rb, rf * 0.8);
      out[k] = ((c / rz) ** 2.4 + (n / rx) ** 2.4) ** (-1 / 2.4);
    }
    return out;
  }
  let sum = 0, n = 0;
  for (const r of out) if (r > 0) { sum += r; n++; }
  if (n < SIDES / 3) return null;
  const mean = sum / n;
  // Holes take the mean, and a buckle or a finger does not make a tent of the whole wrap.
  const cap = mean * (bone === B.handL || bone === B.handR ? 1.12 : 1.28);
  for (let k = 0; k < SIDES; k++) out[k] = out[k]! > 0 ? Math.min(out[k]!, cap) : mean;
  const smooth = out.slice();
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < SIDES; k++) smooth[k] = Math.max(out[k]! * 0.985, (out[(k + SIDES - 1) % SIDES]! + out[k]! * 2 + out[(k + 1) % SIDES]!) / 4);
    out.set(smooth);
  }
  return out;
}

interface Soup { pos: number[]; col: number[]; uv: number[]; idx: number[] }

/** Rings of `SIDES` points joined into a skin; `close` shuts the far end. `flip` when the rings climb toward the front's thumb: it always faces out. */
function skinned(s: Soup, rings: number, close: boolean, flip = false): THREE.BufferGeometry {
  const row = SIDES + 1;
  for (let i = 0; i < rings - 1; i++) for (let k = 0; k < SIDES; k++) {
    const a = i * row + k, b = a + row;
    if (flip) s.idx.push(a, a + 1, b, a + 1, b + 1, b);
    else s.idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  if (close) {
    const last = (rings - 1) * row, tip = s.pos.length / 3 - 1;
    for (let k = 0; k < SIDES; k++) s.idx.push(last + k, tip, last + k + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(s.col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(s.uv, 2));
  g.setIndex(s.idx);
  g.computeVertexNormals();
  // The seam's two edges are one line: they share a normal, or it shows as a crease.
  const nor = g.getAttribute('normal');
  for (let i = 0; i < rings; i++) {
    const a = i * row, b = a + SIDES;
    _p.fromBufferAttribute(nor, a);
    _q.fromBufferAttribute(nor, b);
    _p.add(_q).normalize();
    nor.setXYZ(a, _p.x, _p.y, _p.z);
    nor.setXYZ(b, _p.x, _p.y, _p.z);
  }
  g.computeBoundingSphere();
  return g;
}

const wraps = new Map<string, THREE.BufferGeometry | null>();

/** The wrap for one bone of one kind of body, in that bone's own frame. */
function wrapGeometry(char: CharacterInstance, bone: number, soak: number): THREE.BufferGeometry | null {
  const key = `${char.archetype}:${bone}:${soak}`;
  const have = wraps.get(key);
  if (have !== undefined) return have;
  const wrap = WRAPS[bone];
  let made: THREE.BufferGeometry | null = null;
  if (wrap) {
    const span = frameOf(char.rig, bone, wrap);
    const r = girth(char, bone, span);
    if (r) {
      const s: Soup = { pos: [], col: [], uv: [], idx: [] };
      const rings = wrap.turns * 3 + 1;
      const wide = span.till - span.from;
      for (let i = 0; i < rings; i++) {
        const t = i / (rings - 1);
        for (let k = 0; k <= SIDES; k++) {
          const turn = k / SIDES;
          const a = turn * Math.PI * 2;
          // One strip going round and round: each turn lies over the last, so its edge stands up a little and runs at a slant.
          const lap = (((t * wrap.turns + turn) % 1) + 1) % 1;
          const edge = i === 0 || i === rings - 1 ? 0.1 : 1;
          const out = r[k % SIDES]! + THICK * edge * (0.62 + 0.55 * lap);
          const along = span.from + wide * t + (edge < 1 ? 0 : Math.sin(a * 2 + bone) * 0.0025);
          _p.copy(_axis).multiplyScalar(along).addScaledVector(_u, Math.cos(a) * out).addScaledVector(_w, Math.sin(a) * out);
          s.pos.push(_p.x, _p.y, _p.z);
          s.uv.push(turn * 6, t * wide * 26);
          let away = Math.abs((((turn - wrap.blood) % 1) + 1) % 1);
          away = Math.min(away, 1 - away) * Math.PI * 2 * out;
          // Uneven at the edge, and it creeps along the threads further than across them.
          const size = STAINS[soak]! * (1 + 0.16 * Math.sin(a * 5 + i * 1.3) + 0.1 * Math.sin(a * 11 - i));
          const stain = Math.max(0, 1 - Math.hypot(away / (size * 1.25), ((t - 0.48) * wide) / size));
          _c.copy(gauze).multiplyScalar(0.84 + 0.2 * lap).lerp(soaked, Math.min(1, stain * 2.1));
          s.col.push(_c.r, _c.g, _c.b);
        }
      }
      made = skinned(s, rings, false, _q.crossVectors(_u, _w).dot(_axis) > 0);
    }
  }
  wraps.set(key, made);
  return made;
}

/** Half a patch's side in metres, and how finely it is cut. */
const PATCH = 0.036;
const CUT = 10;
const TURN = Math.PI * 2;
/** A patch as an 18-bit number: the bone it is on, how far round it (64 steps from his front toward his left), how far along it (centimetres), its stain. */
const packed = (bone: number, round: number, along: number, stain: number): number =>
  (stain << 16) | bone | ((((Math.round((round / TURN) * 64) % 64) + 64) % 64) << 4) | (Math.min(63, Math.max(0, Math.round(along * 100) + 16)) << 10);

/** The patch for a hole at `x, y, z` in the bone's own frame. */
export function packPatch(rig: RigDef, bone: number, x: number, y: number, z: number, stain = 1): number {
  frameOf(rig, bone, WRAPS[bone] ?? NECK);
  _p.set(x, y, z);
  const along = _p.dot(_axis);
  return packed(bone, Math.atan2(_p.dot(_w), _p.dot(_u)), along, stain);
}

const _near: number[] = [];
/** A taped square over one hole, cut to the skin under it, in its bone's own frame. */
function patchGeometry(char: CharacterInstance, patch: number): { bone: number; geo: THREE.BufferGeometry } | null {
  const bone = patch & 15, round = (((patch >> 4) & 63) / 64) * TURN, along = (((patch >> 10) & 63) - 16) / 100, stain = STAINS[patch >> 16 & 3]!;
  const geo = (char.mesh as THREE.Mesh | undefined)?.geometry;
  const pos = geo?.getAttribute('position'), si = geo?.getAttribute('skinIndex'), sw = geo?.getAttribute('skinWeight');
  if (!pos || !si || !sw) return null;
  frameOf(char.rig, bone, WRAPS[bone] ?? NECK);
  // The skin near the hole: how far along, how far round, how far out.
  _near.length = 0;
  let mean = 0;
  for (let i = 0; i < pos.count; i++) {
    _p.fromBufferAttribute(pos, i).sub(_origin);
    const a = _p.dot(_axis);
    if (Math.abs(a - along) > PATCH * 2.4) continue;
    let own = 0;
    for (let k = 0; k < 4; k++) {
      const b = si.getComponent(i, k);
      // On a neck, only the neck: not the collar round it.
      if (b === bone || (bone === B.neck ? b === B.head : (bone <= B.head && b <= B.head) || b === char.rig.bones[bone]!.parent)) own += sw.getComponent(i, k);
    }
    if (own < 0.5) continue;
    _p.addScaledVector(_axis, -a);
    const r = _p.length();
    let turn = Math.atan2(_p.dot(_w), _p.dot(_u)) - round;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    if (Math.abs(turn) * r > PATCH * 2.4 || Math.abs(turn) > 1.4) continue;
    _near.push(a, turn, r);
    mean = Math.max(mean, r);
  }
  if (_near.length < 9) return null;
  const row = CUT + 1;
  const out = new Float32Array(row * row);
  const reach = mean;
  for (let i = 0; i < row; i++) for (let k = 0; k < row; k++) {
    const a = along + (i / CUT * 2 - 1) * PATCH, turn = ((k / CUT * 2 - 1) * PATCH) / reach;
    // The outermost skin close by carries the most weight, so it lies on the cloth and not in a fold of it.
    let sum = 0, weight = 0;
    for (let n = 0; n < _near.length; n += 3) {
      const d = Math.hypot(_near[n]! - a, (_near[n + 1]! - turn) * reach);
      const w = Math.exp(-((d / 0.02) ** 2)) * Math.exp((_near[n + 2]! - reach) / 0.012) + 1e-9;
      sum += _near[n + 2]! * w;
      weight += w;
    }
    out[i * row + k] = sum / weight;
  }
  // Tape does not follow every crease.
  const flat = out.slice();
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < row; i++) for (let k = 0; k < row; k++) {
      let sum = 0, n = 0;
      for (let y = Math.max(0, i - 1); y <= Math.min(CUT, i + 1); y++) for (let x = Math.max(0, k - 1); x <= Math.min(CUT, k + 1); x++) { sum += out[y * row + x]!; n++; }
      flat[i * row + k] = Math.max(sum / n, out[i * row + k]! - 0.002);
    }
    out.set(flat);
  }
  const position: number[] = [], color: number[] = [], uv: number[] = [], index: number[] = [];
  for (let i = 0; i < row; i++) for (let k = 0; k < row; k++) {
    const v = i / CUT * 2 - 1, h = k / CUT * 2 - 1, edge = Math.max(Math.abs(v), Math.abs(h));
    // Rounded corners, a rim of tape lying flat and the pad standing up inside it.
    const pull = Math.abs(v) > 0.8 && Math.abs(h) > 0.8 ? 0.9 : 1;
    const a = along + v * pull * PATCH, turn = round + (h * pull * PATCH) / reach;
    const r = out[i * row + k]! + (edge > 0.99 ? 0.0012 : edge > 0.7 ? 0.0035 : 0.0075);
    _p.copy(_axis).multiplyScalar(a).addScaledVector(_u, Math.cos(turn) * r).addScaledVector(_w, Math.sin(turn) * r);
    position.push(_p.x, _p.y, _p.z);
    uv.push(h, v);
    const ragged = 1 + 0.18 * Math.sin(Math.atan2(v, h) * 5 + bone);
    const spot = Math.max(0, 1 - (Math.hypot(v * 1.1, h) * PATCH) / (stain * ragged));
    // The tape keeps the worst of it in.
    _c.copy(edge > 0.7 ? tape : gauze).lerp(soaked, Math.min(edge > 0.7 ? 0.55 : 1, spot * 2));
    color.push(_c.r, _c.g, _c.b);
  }
  const flip = _q.crossVectors(_u, _w).dot(_axis) > 0;
  for (let i = 0; i < CUT; i++) for (let k = 0; k < CUT; k++) {
    const a = i * row + k, b = a + row;
    if (flip) index.push(a, a + 1, b, a + 1, b + 1, b);
    else index.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return { bone, geo: g };
}

const caps = new Map<string, THREE.BufferGeometry>();
/**
 * A tied-off stump in the stump's own frame (gore/stumps/limbs.ts: +Y out of the body, its origin at the joint), at a unit girth:
 * a strap pulled tight above the cut, then gauze over the end of it, red at the tip.
 */
function capGeometry(strap: boolean): THREE.BufferGeometry {
  const key = strap ? 'strap' : 'pad';
  let g = caps.get(key);
  if (g) return g;
  const s: Soup = { pos: [], col: [], uv: [], idx: [] };
  // [along, girth, how much of it is strap, how much is blood], from the body out to the tip.
  const rows: [number, number, number, number][] = strap
    ? [[-1.75, 1.0, 1, 0], [-1.72, 1.13, 1, 0], [-1.3, 1.13, 1, 0], [-1.27, 1.02, 1, 0], [-1.05, 1.04, 0, 0], [-1.0, 1.15, 0, 0], [-0.55, 1.2, 0, 0], [-0.1, 1.22, 0, 0.12], [0.3, 1.14, 0, 0.35], [0.62, 0.9, 0, 0.7], [0.82, 0.5, 0, 0.95]]
    : [[-0.55, 0.98, 0, 0], [-0.5, 1.14, 0, 0], [-0.1, 1.22, 0, 0.1], [0.28, 1.12, 0, 0.35], [0.56, 0.86, 0, 0.7], [0.74, 0.48, 0, 0.95]];
  for (const [i, [along, wide, belt, blood]] of rows.entries()) {
    for (let k = 0; k <= SIDES; k++) {
      const turn = k / SIDES, a = turn * Math.PI * 2;
      const lap = (((i * 0.9 + turn) % 1) + 1) % 1;
      const out = wide * (belt ? 1 : 0.965 + 0.06 * lap);
      s.pos.push(Math.cos(a) * out, along + (belt ? 0 : Math.sin(a + i) * 0.05), Math.sin(a) * out);
      s.uv.push(turn * 6, along * 1.6);
      _c.copy(gauze).multiplyScalar(0.84 + 0.2 * lap).lerp(soaked, Math.min(1, blood * (0.75 + 0.5 * Math.sin(a * 3 + i)))).lerp(strapped, belt);
      s.col.push(_c.r, _c.g, _c.b);
    }
  }
  s.pos.push(0, strap ? 0.92 : 0.82, 0);
  s.uv.push(0, 0);
  s.col.push(soaked.r, soaked.g, soaked.b);
  g = skinned(s, rows.length, true);
  caps.set(key, g);
  return g;
}

/** The windlass: a short stick through the strap, twisted and tucked. */
let stick: THREE.BufferGeometry | null = null;
const stickGeometry = (): THREE.BufferGeometry => {
  if (stick) return stick;
  stick = new THREE.CapsuleGeometry(0.1, 1.5, 3, 8);
  const n = stick.getAttribute('position').count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([0.42, 0.42, 0.4], i * 3);
  stick.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return stick;
};

/** What the stump code knows of where a stump sits and how thick the limb is there (gore/stumps/limbs.ts), handed in so this file needs no gore. */
export interface StumpPlace {
  fit(archetype: string, rig: RigDef, bone: number): { r: readonly [number, number] };
  place(mesh: THREE.Object3D, rig: RigDef, bone: number, side: 'body'): void;
  /** `ctx.render.materials.patch`. */
  patch?: (m: THREE.MeshStandardMaterial) => THREE.MeshStandardMaterial;
}

const NAME = 'bandage';
interface Worn { mask: number; stumps: number; readonly patches: Set<number>; readonly wraps: Map<number, { mesh: THREE.Mesh; soak: number }> }
const worn = new WeakMap<object, Worn>();

const add = (char: CharacterInstance, bone: number, geo: THREE.BufferGeometry, key: string, on: StumpPlace): THREE.Mesh => {
  const mesh = new THREE.Mesh(geo, cloth(on.patch));
  mesh.name = `${NAME}:${key}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  char.attachProp(bone, mesh, true);
  return mesh;
};

/**
 * Puts on whatever `has` says he wears and he is not wearing yet. Nothing comes off before the pool resets him. Safe every frame: it is two
 * comparisons when there is nothing new. `severed` are the bones whose limbs are gone (`stumpBones`).
 */
export function dress(char: CharacterInstance, has: Dressings, severed: readonly number[], stumps: StumpPlace): void {
  const mask = has.bandages, { patches, soaks } = has;
  // The benches' stand-in men have no skeleton to tie anything round.
  if ((mask === 0 && patches.length === 0) || !char.rig.bones.length) return;
  let on = worn.get(char);
  // The pool took everything off this body and gave it to somebody else.
  if (!on || !(char as { props?: { object: THREE.Object3D }[] }).props?.some(p => p.object.name.startsWith(NAME))) worn.set(char, (on = { mask: 0, stumps: 0, patches: new Set(), wraps: new Map() }));
  const fresh = mask & ~on.mask & WRAPPABLE;
  for (let bone = 0; fresh >> bone; bone++) {
    if (!(fresh & (1 << bone))) continue;
    on.mask |= 1 << bone;
    const soak = soakAt(soaks, bone), geo = wrapGeometry(char, bone, soak);
    if (geo) on.wraps.set(bone, { mesh: add(char, bone, geo, String(bone), stumps), soak });
  }
  // Worse than when it was put on: he was hit there again, and it is a fresh wrap over a bigger wound.
  for (const [bone, w] of on.wraps) {
    const soak = soakAt(soaks, bone);
    if (soak <= w.soak) continue;
    w.soak = soak;
    w.mesh.geometry = wrapGeometry(char, bone, soak) ?? w.mesh.geometry;
  }
  for (const patch of patches) {
    if (on.patches.has(patch)) continue;
    on.patches.add(patch);
    const made = patchGeometry(char, patch);
    if (!made) continue;
    const mesh = add(char, made.bone, made.geo, `patch${patch}`, stumps);
    // Cut for this one hole on this one man: it goes when he does.
    mesh.addEventListener('removed', () => made.geo.dispose());
  }
  if (!(mask & TIED)) return;
  for (const bone of severed) {
    if (on.stumps & (1 << bone)) continue;
    on.stumps |= 1 << bone;
    const parent = char.rig.bones[bone]!.parent;
    // At the shoulder and the hip there is no limb left to put a strap round.
    const strap = bone !== B.upperArmL && bone !== B.upperArmR && bone !== B.thighL && bone !== B.thighR;
    const fit = stumps.fit(char.archetype, char.rig, bone);
    const mesh = add(char, parent, capGeometry(strap), `stump${bone}`, stumps);
    const mean = (fit.r[0] + fit.r[1]) / 2;
    mesh.scale.set(fit.r[0] * 1.1, mean, fit.r[1] * 1.1);
    stumps.place(mesh, char.rig, bone, 'body');
    if (!strap) continue;
    const peg = new THREE.Mesh(stickGeometry(), cloth());
    peg.position.set(0, -1.5, 1.24);
    peg.rotation.z = 1.1;
    mesh.add(peg);
  }
}

const REGION_BONE: Readonly<Record<string, number>> = {
  armL: B.upperArmL, forearmL: B.foreArmL, handL: B.handL, armR: B.upperArmR, forearmR: B.foreArmR, handR: B.handR,
  legL: B.thighL, shinL: B.shinL, footL: B.footL, legR: B.thighR, shinR: B.shinR, footR: B.footR,
};
/** The bones his stumps are at, the highest cut on each limb only. */
export function stumpBones(severed: ReadonlySet<string>): number[] {
  const out: number[] = [];
  for (const limb of [['armL', 'forearmL', 'handL'], ['armR', 'forearmR', 'handR'], ['legL', 'shinL', 'footL'], ['legR', 'shinR', 'footR']]) {
    const cut = limb.find(r => severed.has(r));
    if (cut) out.push(REGION_BONE[cut]!);
  }
  return out;
}
