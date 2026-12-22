/** Short-lived visual ownership between a ballistic kill and Gore's ordinary gib.
 * The enemy and its colliders are already gone. Only the posed skin stays on screen. */
import { Vector3 } from 'three';
import type { CharacterInstance, Ctx, DamageInfo } from '../core/contracts';
import { OpenDepth } from '../characters/anatomy/open';
import { HumanoidBone as B } from '../characters/rig';
import { CavitationTuning, PASTE_FRONTS, pasteCavity } from './cavitation';
import { epochOf } from './sliced';
import type { WoundPlanner } from './wounds';

export const MAX_PASTES = 12;
const MAX_TRACKS = 16; // Per body. Longer volleys keep the first 15 contacts and the latest one.

class Track {
  readonly point = new Vector3();
  readonly dir = new Vector3();
  bone = 0;
  length = 0;
  limit = Infinity;
  exit = -1;

  read(char: CharacterInstance, d: DamageInfo, wound?: WoundPlanner): this {
    this.bone = d.bone!;
    this.point.copy(d.point);
    this.dir.copy(d.dir).normalize();
    this.exit = wound?.exitPlaced ? wound.exitBone : -1;
    // Use the actual far surface when measured. Pellets stop inside, so limit their
    // pressure fronts to a short path in the struck part, never through a wall.
    const r = char.rig.bones[this.bone]?.hit?.radius ?? 0.13;
    const depth = this.exit >= 0 ? wound!.exitPoint.distanceTo(this.point) : r * (d.type === 'pellet' ? 1.15 : 2);
    this.limit = d.trackLimit ?? Infinity;
    this.length = Math.min(depth, this.limit, char.rig.height);
    return this;
  }
}

interface Volley {
  epoch: number;
  frame: number;
  type: DamageInfo['type'];
  source: string;
  contact: Vector3;
  count: number;
  tracks: Track[];
}

interface Paste {
  epoch: number;
  born: number;
  tracks: Track[];
  next: number;
  torn: boolean;
  scale: number;
  power: number;
  center: Vector3;
  force: number;
  damage: DamageInfo;
}

const at = new Vector3();

function swell(char: CharacterInstance, p: Paste): boolean {
  const f = PASTE_FRONTS[p.next]!;
  const track = p.tracks[p.next % p.tracks.length]!;
  const first = p.next++ === 0;
  const along = track.length * f.along;
  const reach = Math.min(track.length * f.reach, track.limit - along);
  at.copy(track.point).addScaledVector(track.dir, along);
  const bone = f.along > 0.5 && track.exit >= 0 ? track.exit : track.bone;
  const hold = bone <= B.chest ? 'torso' : bone <= B.head ? 'body' : 'head';
  return char.cavitate!(bone, at, track.dir, undefined, f.height * p.scale * p.power,
    f.width * p.scale, reach, f.girth * p.scale, hold, f.slow, false, first);
}

function rupture(char: CharacterInstance, p: Paste, fx: Ctx['fx']): void {
  p.torn = true;
  for (const t of p.tracks) {
    const radius = p.scale * (p.tracks.length === 1 ? 0.071 : 0.046);
    char.openPatch?.(t.bone, t.point, radius, OpenDepth.toBone);
    char.addWound(t.bone, t.point, radius * 1.35);
    fx.bloodSpray?.(t.point, at.copy(t.dir).negate(), 0.55, true);
    if (t.exit < 0) continue;
    at.copy(t.point).addScaledVector(t.dir, t.length);
    char.openPatch?.(t.exit, at, radius * 1.3, OpenDepth.toBone);
    fx.bloodSpray?.(at, t.dir, 1);
  }
}

/** Pick separated pellet paths, keeping their own bearings instead of an averaged ray between them. */
function spread(tracks: Track[], volley: Volley): void {
  while (tracks.length < PASTE_FRONTS.length) {
    let best: Track | undefined, gap = 0.000025;
    for (let i = 0; i < volley.count; i++) {
      const candidate = volley.tracks[i]!;
      if (!(candidate.length > 0) || candidate.dir.dot(tracks[0]!.dir) < 0.75) continue;
      let nearest = Infinity;
      for (const t of tracks) nearest = Math.min(nearest, t.point.distanceToSquared(candidate.point));
      if (nearest > gap) { best = candidate; gap = nearest; }
    }
    if (!best) break;
    tracks.push(best);
  }
}

export class PasteField {
  private recent = new WeakMap<CharacterInstance, Volley>();
  private readonly pending = new Map<CharacterInstance, Paste>();

  /** Called immediately after onBody, while the planner still describes this exact shot. */
  record(char: CharacterInstance, d: DamageInfo, contact: Vector3, frame: number, wound: WoundPlanner): void {
    if (!char.cavitate || CavitationTuning.strength <= 0 || d.bone === undefined || !char.bones[d.bone] ||
        !(d.dir.lengthSq() > 0) || !pasteCavity(d.type, d.source, d.load)) return;
    let v = this.recent.get(char);
    if (!v) {
      v = { epoch: -1, frame: -1, type: d.type, source: '', contact: new Vector3(), count: 0, tracks: [] };
      this.recent.set(char, v);
    }
    const epoch = epochOf(char);
    if (d.type !== 'pellet' || d.type !== v.type || frame !== v.frame || epoch !== v.epoch || d.source !== v.source) v.count = 0;
    v.frame = frame;
    v.epoch = epoch;
    v.type = d.type;
    v.source = d.source;
    v.contact.copy(contact);
    const i = Math.min(v.count, MAX_TRACKS - 1);
    (v.tracks[i] ??= new Track()).read(char, d, wound);
    v.count = i + 1;
  }

  has(char: CharacterInstance): boolean {
    const p = this.pending.get(char);
    return !!p && p.epoch === epochOf(char) && !!char.root.parent;
  }

  start(char: CharacterInstance, center: Vector3, force: number, d: DamageInfo, time: Ctx['time']): Paste | null {
    if (!char.cavitate || !char.root.parent || !char.root.visible || this.pending.size >= MAX_PASTES ||
        d.vaporize || d.slicePlaneNormal || CavitationTuning.strength <= 0 || !(d.dir.lengthSq() > 0)) return null;
    const k = pasteCavity(d.type, d.source, d.load);
    if (!(k > 0)) return null;
    const epoch = epochOf(char);
    const v = this.recent.get(char);
    const volley = v && v.frame === time.frame && v.epoch === epoch && v.source === d.source && v.type === d.type ? v : undefined;
    // A plate transfer recorded the skin underneath. A direct gib or co-op kill
    // without a preceding wound still carries its own point, bone and direction.
    const onSkin = !d.surface || d.surface.part === -1;
    const hit = volley && volley.contact.distanceToSquared(d.point) < 1e-6 ? volley.tracks[volley.count - 1] :
      onSkin && d.bone !== undefined && char.bones[d.bone] ? new Track().read(char, d) : undefined;
    if (!hit || !(hit.length > 0)) return null;
    const tracks = [hit];
    if (d.type === 'pellet' && volley) spread(tracks, volley);
    const energy = k * (d.type === 'pellet' ? volley?.count ?? 1 : 1);
    const p: Paste = {
      epoch, born: time.elapsed, tracks, next: 0, torn: false,
      scale: (char.rig.height / 1.85) ** 0.7,
      power: (0.76 + 0.24 * Math.min(1, energy / 2)) * (Math.min(10, CavitationTuning.strength) / 10) ** 0.35,
      center: center.clone(), force,
      // DamageInfo, its vectors and the enemy centre all come from reusable storage.
      damage: { source: d.source, type: d.type, amount: d.amount, force: d.force, point: d.point.clone(), dir: d.dir.clone(), torso: d.torso },
    };
    if (!swell(char, p)) return null;
    this.recent.delete(char);
    this.pending.set(char, p);
    return p;
  }

  update(now: number, fx: Ctx['fx'], finish: (char: CharacterInstance, center: Vector3, force: number, damage: DamageInfo) => void): void {
    if (!this.pending.size) return;
    for (const [char, p] of this.pending) {
      if (!this.has(char)) { this.pending.delete(char); continue; }
      const age = now - p.born;
      while (p.next < PASTE_FRONTS.length && age >= PASTE_FRONTS[p.next]!.at) swell(char, p);
      if (!p.torn && age >= CavitationTuning.pasteRupture) rupture(char, p, fx);
      if (age + 1e-8 < CavitationTuning.pasteBeat) continue;
      this.pending.delete(char);
      finish(char, p.center, p.force, p.damage);
    }
  }

  forget(char: CharacterInstance): void {
    this.recent.delete(char);
    this.pending.delete(char);
  }

  clear(retire: (char: CharacterInstance) => void): void {
    this.recent = new WeakMap();
    for (const [char, p] of this.pending) {
      if (p.epoch !== epochOf(char)) continue;
      retire(char);
      char.release();
    }
    this.pending.clear();
  }
}
