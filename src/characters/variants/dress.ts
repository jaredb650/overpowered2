/**
 * Puts a subtype's guns, headgear and plates on a pooled body (`looks.ts` says which). Everything fitted here is marked
 * `untilReset`, so the pool hands the body back as it was baked. Load the models first (`loadVariant`).
 */
import type * as THREE from 'three';
import { archetypeById } from '../archetypes';
import type { Character } from '../Character';
import type { CharacterLibraryImpl as CharacterLibrary } from '../CharacterLibrary';
import { HumanoidBone as B } from '../rig';
import { modelsOf, rankLook, VARIANTS, type RankLook, type VariantId, type Worn } from './looks';

/** The library's own prop loader and mesh maker. */
type Props = Pick<CharacterLibrary, 'arm' | 'prop' | 'load'>;

export interface DressOptions {
  rank?: RankLook;
  /** Whether he was issued a helmet (`endlessPlateCount`). A bare head is where the caps and berets go. */
  helmeted?: boolean;
  /** 0..1, his own: picks between shells, cap or bare head. */
  roll?: number;
  /** The squad's team lead. */
  lead?: boolean;
}

const lookOf = (id: VariantId, o: DressOptions) => rankLook(id, o.rank ?? 'regular', o.helmeted ?? true, o.roll ?? 0, o.lead);

/** The body to spawn for this man. */
export const variantBody = (id: VariantId, o: DressOptions = {}): string => lookOf(id, o).body;

export async function loadVariant(lib: Props, id: VariantId, o: DressOptions = {}): Promise<void> {
  const look = lookOf(id, o);
  const models = new Set([...modelsOf(id).slice(1), look.head, ...look.extra.map(w => w.model)].filter((m): m is string => !!m));
  await lib.load([look.body]);
  await Promise.all([...models].map(m => lib.prop(m)));
}

export async function dressVariant(lib: Props, char: Character, id: VariantId, o: DressOptions = {}): Promise<void> {
  const v = VARIANTS[id], look = lookOf(id, o);
  // What the archetype carries by default comes off: the subtype brings its own.
  for (const p of char.props) if (p.bone === B.handR || p.bone === B.head || p.bone === B.chest) p.object.visible = false;
  const kit = [{ model: v.gun, socket: 'handR' }];
  if (look.head) kit.push({ model: look.head, socket: 'head' });
  if (v.back) kit.push({ model: v.back, socket: 'back' });
  lib.arm(char, kit, v.stance);
  const scale = archetypeById(char.archetype).proportions.scale;
  const wear = async (w: Worn) => {
    const mesh = await lib.prop(w.model);
    mesh.scale.setScalar(scale);
    mesh.userData.armed = true;
    char.attachProp(w.bone, mesh, true);
  };
  for (const w of [...v.worn, ...look.extra]) await wear(w);
  if (v.onGun) {
    const gun = char.bones[B.handR]!.children.find((c): c is THREE.Mesh => c.visible && c.name === v.gun);
    if (gun) gun.add(await lib.prop(v.onGun));
  }
}
