import { SHELL, shellSlots, type ShellSlot } from '../../src/characters/elite/shell';
import type { EliteId } from '../../src/characters/elite/ids';
import { Field, Op, type Edit, type Model } from './model';
import { compact, fieldNormals, meshNormals, simplify } from './meshops';
import { polygonize } from './polygonize';
import { insets } from './parts/elite';
import { B } from './parts/skeleton';

const slots = new WeakMap<Edit, ShellSlot>();
export const shells = new WeakMap<Model, Model>();

/** A bone can carry several separately breakable pieces. Mark their edits while sculpting,
 * leaving the combined field intact for straps and other surface probes. */
export function markShell(m: Model, start: number, slot: ShellSlot): void {
  for (let i = start; i < m.edits.length; i++) if (!slots.has(m.edits[i]!)) slots.set(m.edits[i]!, slot);
}

function split(shell: Model) {
  const groups = new Map<ShellSlot, Edit[]>();
  const byBone = new Map<number, ShellSlot>();
  for (const [slot, [bone]] of Object.entries(SHELL)) if (!byBone.has(bone)) byBone.set(bone, slot as ShellSlot);
  let slot: ShellSlot | undefined;
  for (const e of shell.edits) {
    // Cuts, paint and inset lights belong to the preceding solid.
    if (e.op === Op.Add) slot = e.bone === B.neck ? 'mask' : byBone.get(e.bone);
    slot = slots.get(e) ?? slot;
    if (!slot) throw new Error('Unassigned elite shell edit on bone ' + e.bone);
    if (!groups.has(slot)) groups.set(slot, []);
    groups.get(slot)!.push(e);
  }
  return groups;
}

/** Bake closed, independently simplified solids. Position (tenths of a mm), normal and
 * sRGB are 12 bytes per vertex. Small light strips are preserved as oriented rectangles. */
export function bakeShell(shell: Model, id: EliteId): Uint8Array {
  const groups = split(shell);
  const chunks: Uint8Array[] = [];
  for (const slot of shellSlots(id)) {
    const edits = groups.get(slot);
    if (!edits) throw new Error(id + ' missing ' + slot);
    groups.delete(slot);
    const geo = edits.filter(e => !e.detail);
    const field = new Field(geo);
    const fine = new Field(edits.filter(e => !insets.has(e)));
    const raw = polygonize(geo, 0.004);
    const target = Math.min(1800, 160 + geo.length * 64);
    const indices = simplify(raw, meshNormals(raw), target, 0.4);
    const { mesh } = compact({ positions: raw.positions, indices });
    const normals = fieldNormals(field, mesh.positions, 0.005);
    const lights = edits.flatMap(e => insets.get(e) ?? []);
    const n = mesh.positions.length / 3;
    if (!n || n >= 65536 || mesh.indices.length >= 65536) throw new Error(id + ' invalid ' + slot);
    const bytes = new Uint8Array(6 + n * 12 + mesh.indices.length * 2 + lights.length * 2);
    const view = new DataView(bytes.buffer);
    let cursor = 0;
    const put = (x: number) => { view.setUint16(cursor, x, true); cursor += 2; };
    put(n); put(mesh.indices.length); put(lights.length);
    const sample = { r: 0, g: 0, b: 0, rough: 0, metal: 0, emissive: 0, detail: 0, wear: 0, soft: 0 };
    for (let v = 0; v < n * 3; v += 3) {
      for (let k = v; k < v + 3; k++) put(Math.round(mesh.positions[k]! * 10000));
      for (let k = v; k < v + 3; k++) bytes[cursor++] = Math.round(normals[k]! * 127);
      fine.material(mesh.positions[v]!, mesh.positions[v + 1]!, mesh.positions[v + 2]!, sample);
      // Bring back the worn edges of the original atlas without painting the thin LEDs
      // across an entire simplified triangle. They get their own geometry at load time.
      const curvature = field.gradient(mesh.positions[v]!, mesh.positions[v + 1]!, mesh.positions[v + 2]!, 0.006, [0, 0, 0]);
      const wear = Math.min(0.23, Math.max(0, curvature - 28) * 0.0014) * sample.wear;
      for (const c of [sample.r, sample.g, sample.b]) bytes[cursor++] = Math.round(Math.min(1, Math.max(0, c + wear)) * 255);
    }
    for (const i of mesh.indices) put(i);
    for (const x of lights) put(Math.round(x * 10000));
    chunks.push(bytes);
  }
  if (groups.size) throw new Error(id + ' unmounted ' + [...groups.keys()]);
  return Buffer.concat(chunks);
}
