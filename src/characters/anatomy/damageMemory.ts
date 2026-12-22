import { WoundKind, WoundRegion, type WoundKindId, type WoundSpec } from './wounds';

/** Separate from the 32 shader marks. Nothing is allocated for untouched bodies. */
export const MAX_DAMAGE_CELLS = 96;
const STRIDE = 16;

/** A patch of missing material in bind space. The normal points into the skin.
 * Its first centre stays fixed so a trail of overlapping contacts cannot drag a
 * deep opening all the way across a limb. The shader slot itself can move. */
export interface DamageCell {
  cx: number; cy: number; cz: number;
  nx: number; ny: number; nz: number;
  regions: number;
  bone: number;
  surface: boolean;
  kind: WoundKindId;
  /** Radius before the extra torn margin, and reach into the body, in metres. */
  radius: number;
  depth: number;
  /** Fraction of each layer left. */
  cloth: number;
  skin: number;
  muscle: number;
  boneIntegrity: number;
  /** How far a split has progressed through the remaining hard layer, 0..1. */
  fracture: number;
  hits: number;
  loss: number;
  /** Unique current representative. Losing it does not restore the material. */
  slot: number;
  visible: boolean;
  tear: number;
  /** Broken radial links, or longitudinal stations for a line cut.
   * Surface in the low byte, deeper layer in the high byte. */
  breaks: number;
  /** Missing inner and outer solid sectors in the original skin fit. */
  chips?: number;
  undercut?: number;
  /** A separate finite track owns the interior, never this mark's surface normal. */
  ballistic?: boolean;
}

// Work needed to remove each successive layer. An ordinary contact spends
// roughly one unit. A wider/deeper contact can cross more than one boundary.
const CLOTH = 0.55, SKIN = 1.7, MUSCLE = 3.55, BONE = 7.05;
const saturate = (x: number) => Math.min(1, Math.max(0, x));
const f = Math.fround;

function erode(c: DamageCell, loss: number): void {
  // Round the stored inputs once, so a trip through a Float32 snapshot does
  // not change a later threshold decision.
  c.loss = f(Math.min(BONE, loss));
  c.cloth = saturate((CLOTH - c.loss) / CLOTH);
  c.skin = saturate((SKIN - c.loss) / (SKIN - CLOTH));
  c.muscle = saturate((MUSCLE - c.loss) / (MUSCLE - SKIN));
  c.boneIntegrity = saturate((BONE - c.loss) / (BONE - MUSCLE));
  c.fracture = saturate(1 - c.boneIntegrity / 0.45);
}

const mask = WoundRegion.all | WoundRegion.cranial;

/** Paint, dents and scorch alone do not remove the surface. */
export function removesMaterial(w: WoundSpec): boolean {
  return (w.kind <= WoundKind.gash || w.kind === WoundKind.sear)
    && w.radius > 0 && w.depth > 0 && !!(w.regions & WoundRegion.all)
    && w.nx * w.nx + w.ny * w.ny + w.nz * w.nz > 0.5;
}

/** Nearest existing opening on the same sheet. Never use a loose capsule
 * estimate to erode a different, measured surface. At bends the chord lies
 * across the average normal. This also rejects stacked parallel surfaces. */
export function findDamageCell<T extends Readonly<DamageCell>>(
  cells: readonly T[], w: Pick<WoundSpec, 'cx' | 'cy' | 'cz' | 'nx' | 'ny' | 'nz' | 'regions' | 'radius'>,
  surface: boolean, bone: number, eligible?: (c: T) => boolean,
): T | undefined {
  let best: T | undefined;
  let distance = Infinity;
  for (const c of cells) {
    if (c.surface !== surface || c.regions !== (w.regions & mask) || c.bone !== bone) continue;
    const x = w.cx - c.cx, y = w.cy - c.cy, z = w.cz - c.cz;
    const d = x * x + y * y + z * z;
    const r = Math.min(0.042, Math.max(0.006, c.radius * 0.9, w.radius * 0.75));
    if (d >= distance || d > r * r || w.nx * c.nx + w.ny * c.ny + w.nz * c.nz < 0.6) continue;
    const gap = x * (c.nx + w.nx) + y * (c.ny + w.ny) + z * (c.nz + w.nz);
    if (Math.abs(gap) > 0.005 + 0.36 * Math.sqrt(d)) continue;
    if (eligible && !eligible(c)) continue;
    best = c;
    distance = d;
  }
  return best;
}

export class DamageMemory {
  readonly cells: DamageCell[] = [];
  private readonly slots: (DamageCell | undefined)[] = [];

  find(w: WoundSpec, surface: boolean, bone: number, eligible?: (c: DamageCell) => boolean): DamageCell | undefined {
    return findDamageCell(this.cells, w, surface, bone, eligible);
  }

  /** Spend the original contact's work, never the already enlarged visual
   * mark's. Older slots at this opening are now safe to recycle first. */
  strike(prior: DamageCell | undefined, w: WoundSpec, surface: boolean, bone: number,
         slot: number, kind: WoundKindId, radius: number, depth: number): DamageCell {
    let c = prior;
    if (!c) {
      if (this.cells.length === MAX_DAMAGE_CELLS) this.makeRoom();
      c = {
        cx: f(w.cx), cy: f(w.cy), cz: f(w.cz), nx: f(w.nx), ny: f(w.ny), nz: f(w.nz),
        bone, regions: w.regions & mask, surface,
        kind, radius: 0, depth: 0, slot: -1, visible: false, tear: 0, breaks: 0, hits: 0, loss: 0,
        cloth: 1, skin: 1, muscle: 1, boneIntegrity: 1, fracture: 0,
      };
      this.cells.push(c);
    }
    const scale = w.kind === WoundKind.crater ? 1.45 : w.kind === WoundKind.exit ? 0.85 : 1;
    erode(c, c.loss + Math.min(3.8, scale * (0.62 + 18 * w.radius + 3 * w.depth)));
    c.hits = Math.min(65535, c.hits + 1);
    c.kind = kind;
    c.radius = f(radius);
    c.depth = f(depth);
    if (c.slot >= 0) this.slots[c.slot] = undefined;
    this.unlink(slot);
    this.slots[slot] = c;
    c.slot = slot;
    c.visible = true;
    return c;
  }

  /** At pressure retire a shallow, already-hidden opening. No averaging
   * across unrelated body regions or through the back of a thin limb. */
  private makeRoom(): void {
    let index = 0, least = Infinity;
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i]!;
      if (!c.visible && c.loss < least) {
        least = c.loss;
        index = i;
      }
    }
    this.cells.splice(index, 1);
  }

  private unlink(slot: number): void {
    const c = this.slots[slot];
    if (c) {
      c.visible = false;
      c.slot = -1;
      this.slots[slot] = undefined;
    }
  }

  /** Match the book's packed order after a removal, including a fallback
   * wound's last-slot swap. */
  remove(slot: number, last: number, ordered: boolean): void {
    this.unlink(slot);
    for (let i = slot; i < last; i++) {
      const c = this.slots[ordered ? i + 1 : last];
      this.slots[i] = c;
      if (c) c.slot = i;
      if (!ordered) break;
    }
    this.slots[last] = undefined;
  }

  /** Keep the first distinct opening and the strongest representative of
   * each developed area ahead of minor marks or duplicate traces. */
  priority(slot: number): number {
    const c = this.slots[slot];
    if (!c) return 0;
    if (c.hits > 1) return 4 + c.loss;
    if (c === this.cells[0] && !c.tear) return 3;
    // Even an isolated hole is worth keeping ahead of a redundant crater
    // texel when a wider mark already covers that crater.
    return 1.5;
  }

  save(): Float32Array {
    const out = new Float32Array(this.cells.length * STRIDE);
    let i = 0;
    for (const c of this.cells) {
      out[i++] = c.cx; out[i++] = c.cy; out[i++] = c.cz;
      out[i++] = c.nx; out[i++] = c.ny; out[i++] = c.nz;
      // These two fields used one and three bits. A further twenty each
      // keep the same stride and remain exact in a Float32 snapshot.
      out[i++] = c.regions; out[i++] = c.bone; out[i++] = +c.surface | ((c.chips ?? 0) << 1);
      out[i++] = c.kind | ((c.undercut ?? 0) << 3); out[i++] = c.radius; out[i++] = c.depth;
      // Two bits of tear stage, 16 broken links, and one flag for a
      // separately measured channel. Older saves have that flag clear.
      out[i++] = c.hits; out[i++] = c.loss; out[i++] = c.slot; out[i++] = c.tear | (c.breaks << 2) | (c.ballistic ? 1 << 18 : 0);
    }
    return out;
  }

  /** Snapshots and detached copies never share mutable cells. */
  constructor(source?: Float32Array | DamageMemory) {
    if (!source) return;
    if (source instanceof DamageMemory) {
      for (const c of source.cells) this.cells.push({ ...c });
    } else {
      for (let i = 0; i < source.length; i += STRIDE) {
        const c: DamageCell = {
          cx: source[i]!, cy: source[i + 1]!, cz: source[i + 2]!,
          nx: source[i + 3]!, ny: source[i + 4]!, nz: source[i + 5]!,
          regions: source[i + 6]!, bone: source[i + 7]!, surface: !!(source[i + 8]! & 1),
          kind: (source[i + 9]! & 7) as WoundKindId, radius: source[i + 10]!, depth: source[i + 11]!,
          hits: source[i + 12]!, loss: source[i + 13]!, slot: source[i + 14]!,
          visible: source[i + 14]! >= 0, tear: source[i + 15]! & 3, breaks: (source[i + 15]! >>> 2) & 65535,
          cloth: 1, skin: 1, muscle: 1, boneIntegrity: 1, fracture: 0,
        };
        if (source[i + 15]! & (1 << 18)) c.ballistic = true;
        if (source[i + 8]! >= 2) c.chips = source[i + 8]! >>> 1;
        if (source[i + 9]! >= 8) c.undercut = source[i + 9]! >>> 3;
        erode(c, c.loss);
        this.cells.push(c);
      }
    }
    for (const c of this.cells) if (c.visible) this.slots[c.slot] = c;
  }
}
