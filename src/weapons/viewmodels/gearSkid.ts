import * as THREE from 'three';
import { Gore6 } from '../../core/gore6';
import { Kind } from './kit/mesher';
import { bakeCover, bakeEdges, GearPath, type GearExposure } from './gearSurface';

const a = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3();
const centre = new THREE.Vector3(), tangent = new THREE.Vector3(), cross = new THREE.Vector3();
const incoming = new THREE.Vector3(), eye = new THREE.Vector3(), view = new THREE.Vector3();
const inverse = new THREE.Matrix4();
const landing = () => ({ start: new THREE.Vector3(), delta: new THREE.Vector3(), normal: new THREE.Vector3(),
  ao: 0, width: 0, score: -Infinity, index: 0, distance: 0, lateral: 0 });
const hit = landing();
const choices = Array.from({ length: 10 }, landing);
const trial = new GearPath();
const gravity = new THREE.Vector3(), source = new THREE.Vector3(), target = new THREE.Vector3();
export const SKID_FACES = 64;
const faces = new WeakMap<THREE.BufferGeometry, Int32Array>();
const area = new Float32Array(SKID_FACES);

function eligible(g: THREE.BufferGeometry, i: number, hand: boolean): boolean {
  const { aBlood, aSurf, aKind, skinIndex, skinWeight } = g.attributes;
  return aBlood!.getY(i) >= 0.995 && aBlood!.getX(i) >= 0.055 && aSurf!.getW(i) <= 0.4 && aKind!.getX(i) !== Kind.fabric
    && (!hand || (skinIndex!.getX(i) === 3 && skinWeight!.getX(i) >= 0.999));
}

/** Once alongside the existing reach mask. Keep one broad triangle per bucket so thousands
 * of tiny bevels can't crowd out all the usable faces. */
export function bakeSkids(g: THREE.BufferGeometry, hand: boolean): void {
  const index = g.index;
  if (!index) return;
  const offsets = new Int32Array(SKID_FACES).fill(-1);
  area.fill(0);
  const pos = g.attributes.position!;
  if (Gore6.firstPerson) {
    const mask = new Uint8Array(pos.count);
    for (let i = 0; i < mask.length; ++i) mask[i] = +eligible(g, i, hand);
    bakeEdges(g, mask);
    bakeCover(g, hand);
  }
  for (let i = 0, j = 0; i < index.count; i += 3, j = (j + 1) % SKID_FACES) {
    const ia = index.getX(i), ib = index.getX(i + 1), ic = index.getX(i + 2);
    a.fromBufferAttribute(pos, ia);
    u.fromBufferAttribute(pos, ib).sub(a);
    v.fromBufferAttribute(pos, ic).sub(a);
    const score = n.crossVectors(u, v).lengthSq();
    if (score <= area[j]! || !eligible(g, ia, hand) || !eligible(g, ib, hand) || !eligible(g, ic, hand)) continue;
    area[j] = score;
    offsets[j] = i;
  }
  faces.set(g, offsets);
}

/** Pick a glancing path from the broad faces. The returned scratch belongs to this call only. */
export function findSkid(g: THREE.BufferGeometry, frame: THREE.Matrix4, from: THREE.Vector3,
  amount: number, offset: number, exposure?: GearExposure): typeof hit | undefined {
  const index = g.index, offsets = faces.get(g);
  if (!index || !offsets) return;
  const { position, aAlb } = g.attributes;
  const hand = g.hasAttribute('skinIndex');
  inverse.copy(frame).invert();
  incoming.copy(from).negate().transformDirection(inverse);
  eye.setFromMatrixPosition(inverse);
  let best = -Infinity;
  if (exposure) for (const pick of choices) pick.score = -Infinity;
  for (let j = 0; j < offsets.length; j++) {
    const i = offsets[j]!;
    if (i < 0) continue;
    const ia = index.getX(i), ib = index.getX(i + 1), ic = index.getX(i + 2);
    const ao = (aAlb!.getW(ia) + aAlb!.getW(ib) + aAlb!.getW(ic)) / 3;
    if (ao < 0.25) continue;
    a.fromBufferAttribute(position!, ia);
    u.fromBufferAttribute(position!, ib).sub(a);
    v.fromBufferAttribute(position!, ic).sub(a);
    const area2 = n.crossVectors(u, v).length();
    const height = area2 / Math.max(u.length(), v.length(), u.distanceTo(v), 1e-6);
    if (height < 0.0025) continue;
    n.multiplyScalar(1 / area2);
    const incidence = -incoming.dot(n);
    // The incoming path starts 45 mm above the face for its final 300 mm of travel.
    if (incidence < -0.12 || incidence > 0.985) continue;
    centre.addVectors(u, v).multiplyScalar(1 / 3).add(a);
    view.copy(centre).applyMatrix4(frame);
    if (view.z > -0.16 || Math.abs(view.y) > -view.z * 0.49 || Math.abs(view.x) > -view.z * 0.8) continue;
    const visible = cross.subVectors(eye, centre).normalize().dot(n);
    if (visible < 0.12) continue;

    // At the centroid all three barycentric weights are 1/3. Their rates along the incoming
    // tangent give the distances to the first edge both ways. Leave a margin at each end.
    tangent.copy(incoming).addScaledVector(n, incidence).normalize();
    const db = cross.crossVectors(tangent, v).dot(n);
    const dc = cross.crossVectors(u, tangent).dot(n);
    const da = -db - dc;
    const range = (0.008 + 0.018 * amount) * (1 - incidence * 0.7);
    const before = Math.min(range, 0.255 * area2 / Math.max(da, db, dc));
    const after = Math.min(range, -0.255 * area2 / Math.min(da, db, dc));
    const distance = before + after;
    if (distance < 0.003) continue;
    // The far end of a glove often wraps behind the held item. Favour its exposed wrist
    // and keep the main streak above the lower edge of the HUD.
    const penalty = hand ? centre.length() * 11 : Math.abs(view.y / view.z - 0.18) * 2.4;
    const score = visible + incidence * 0.55 + Math.min(distance * 18, 0.38) + ao * 0.54
      + ((j + 1) * offset % 1) * 0.23 - penalty;
    let candidate = hit;
    if (exposure) {
      candidate = choices[choices.length - 1]!;
      if (score <= candidate.score) continue;
      let rank = choices.length - 1;
      while (rank && choices[rank - 1]!.score < score) {
        choices[rank] = choices[rank - 1]!;
        --rank;
      }
      choices[rank] = candidate;
    } else {
      if (score <= best) continue;
      best = score;
    }
    candidate.start.copy(centre).addScaledVector(tangent, -before);
    candidate.delta.copy(tangent).multiplyScalar(distance);
    candidate.normal.copy(n);
    candidate.ao = ao;
    candidate.width = Math.min(0.005, height * 0.24);
    candidate.score = score;
    candidate.lateral = 0;
    candidate.index = i;
    candidate.distance = (hand ? 0.022 + 0.038 * amount : 0.035 + 0.065 * amount) * (1 - incidence * 0.67);
  }
  if (!exposure) return best > -Infinity ? hit : undefined;
  gravity.copy(exposure.gravity).transformDirection(inverse);
  let chosen: typeof hit | undefined;
  for (const pick of choices) {
    if (pick.score === -Infinity || pick.score + 0.57 < best) break;
    if (exposure.busy(pick.start)) continue;
    trial.trace(g, pick.start, pick.index, pick.delta, pick.distance, gravity);
    if (!trial.count || trial.length < 0.003) continue;
    if (pick.score + Math.min(0.31, trial.length * 7) + Math.min(0.26, (trial.count - 1) * 0.13) <= best) continue;
    target.copy(pick.start).applyMatrix4(frame);
    source.copy(target).addScaledVector(from, 0.3).addScaledVector(n.copy(pick.normal).transformDirection(frame), 0.045);
    if (!exposure.clear(exposure.eye, target)) continue;
    if (!exposure.clear(source, target)) {
      // The middle of the returning fan can be blocked by a raised part.
      // Try its exposed flank (17 degrees), and fit to that actual incidence.
      pick.lateral = Math.sign(exposure.eye.x - target.x) * 0.093;
      source.x += pick.lateral;
      if (!exposure.clear(source, target)) continue;
      pick.delta.subVectors(target, source).transformDirection(inverse);
      trial.trace(g, pick.start, pick.index, pick.delta, pick.distance, gravity);
      if (!trial.count || trial.length < 0.003) continue;
    }
    const score = pick.score + Math.min(0.31, trial.length * 7) + Math.min(0.26, (trial.count - 1) * 0.13);
    if (score <= best) continue;
    trial.sample(trial.length * 0.84, target, n, tangent);
    target.applyMatrix4(frame);
    if (!exposure.clear(exposure.eye, target)) continue;
    chosen = pick;
    best = score;
  }
  return chosen;
}

export function fitSkid(path: GearPath, g: THREE.BufferGeometry, frame: THREE.Matrix4, pick: typeof hit,
  exposure: GearExposure): void {
  gravity.copy(exposure.gravity).transformDirection(inverse.copy(frame).invert());
  path.trace(g, pick.start, pick.index, pick.delta, pick.distance, gravity);
}
