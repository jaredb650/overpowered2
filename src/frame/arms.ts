/**
 * The arm guns a Frame can wear, as models: one `Gun` for each kind on each side, built when first worn and kept. Shared by the
 * Frame a player sits in (seat.ts) and another player's copy of it (puppet.ts), so both draw the same loadout.
 *
 * Each model is drawn natively for one side and mirrored on the other so its drum, clip, or breech always faces outward.
 */
import { gauntlet } from './models/armor';
import { frameMaterials } from './models/finish';
import type * as THREE from 'three';
import type { ModelMaterials } from '../progression/modelkit';
import { Gun, type GunSpec } from '../vehicles/guns';
import type { ArmKind, ArmSide } from './loadout';
import { ROTARY_ARM } from './models/rotary';
import { CANNON_ARM } from './models/cannon40';
import { HOWITZER_ARM } from './models/howitzer105';
import { VULCAN30_ARM } from './models/vulcan30';
import { BEAM_ARM } from './models/beam';
import { CLUSTER_ARM } from './models/cluster';
import { SHOTGUN_ARM } from './models/shotgun';
import { GRENADE_ARM } from './models/grenade';
import { SWORD_ARM } from './models/sword';
import { BUNKER_ARM } from './models/bunker';
import { FLAMER_ARM } from './models/flamer';
import { PLASMA_ARM } from './models/plasma';
import { RAIL_ARM } from './models/rail';
import { SHIELD_ARM } from './models/shield';
import { BUREAU_PALETTE, paletteKey, type FramePalette } from './models/palette';

const SPECS: Readonly<Record<ArmKind, GunSpec>> = {
  rotary: ROTARY_ARM,
  cannon40: CANNON_ARM,
  howitzer105: HOWITZER_ARM,
  vulcan30: VULCAN30_ARM,
  beam: BEAM_ARM,
  cluster: CLUSTER_ARM,
  shotgun: SHOTGUN_ARM,
  grenade: GRENADE_ARM,
  sword: SWORD_ARM,
  bunker: BUNKER_ARM,
  flamer: FLAMER_ARM,
  plasma: PLASMA_ARM,
  rail: RAIL_ARM,
  shield: SHIELD_ARM,
};

/** The side each model was drawn for. */
const NATIVE: Readonly<Record<ArmKind, ArmSide>> = {
  rotary: 'left',
  cannon40: 'right',
  howitzer105: 'right',
  vulcan30: 'left',
  beam: 'right',
  cluster: 'right',
  shotgun: 'right',
  grenade: 'right',
  sword: 'left',
  bunker: 'left',
  flamer: 'left',
  plasma: 'right',
  rail: 'right',
  shield: 'left',
};

export class ArmRack {
  /** Per side, per kind; and every one built, for hiding without an iterator a frame. */
  private readonly bySide: Record<ArmSide, Partial<Record<ArmKind, Gun>>> = { left: {}, right: {} };
  private readonly all: Gun[] = [];
  private palette: FramePalette = BUREAU_PALETTE;
  private paletteSig: string = paletteKey(BUREAU_PALETTE);

  /** `ready`: the guns to build now rather than on first wear (the standard Frame's, and the howitzer Foreclosure fits). */
  constructor(private readonly materials: ModelMaterials, private readonly scene: THREE.Scene,
    ready: readonly (readonly [ArmSide, ArmKind])[] = []) {
    this.materials = frameMaterials(materials);
    for (const [side, kind] of ready) this.gun(side, kind);
  }

  /** Re-tints all arm models lazily by clearing cached guns when the active paint palette changes. */
  setPalette(palette: FramePalette): void {
    const sig = paletteKey(palette);
    if (sig === this.paletteSig) return;
    this.palette = palette;
    this.paletteSig = sig;
    for (let i = 0; i < this.all.length; i++) this.all[i]!.dispose();
    this.all.length = 0;
    this.bySide.left = {};
    this.bySide.right = {};
  }

  /** The model for `kind` on `side`, built the first time it is asked for. Hidden until posed. */
  gun(side: ArmSide, kind: ArmKind): Gun {
    const row = this.bySide[side];
    let g = row[kind];
    if (!g) {
      const native = NATIVE[kind];
      const spec = SPECS[kind];
      g = row[kind] = new Gun(this.materials, this.scene, {
        ...spec,
        build(b) {
          spec.build(b);
          gauntlet(b, native === 'left' ? -1 : 1, kind === 'rotary' || kind === 'rail' || kind === 'cannon40');
        },
      }, native !== side, this.palette);
      this.all.push(g);
    }
    return g;
  }

  /** Every gun hidden but these two. */
  only(left: Gun, right: Gun): void {
    for (let i = 0; i < this.all.length; i++) {
      const g = this.all[i]!;
      if (g !== left && g !== right) g.hide();
    }
  }

  hideAll(): void {
    for (let i = 0; i < this.all.length; i++) this.all[i]!.hide();
  }
}
