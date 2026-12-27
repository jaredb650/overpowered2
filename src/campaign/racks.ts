/** A weapon lying on the map, marked on the HUD, waiting to be walked over. The mission decides what it means. */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import type { ModId, WeaponId } from '../core/gameplay';
import { WEAPONS } from '../weapons/data';
import type { ViewDef } from '../weapons/viewmodels/def';
import { dressModel, restingModel } from '../weapons/viewmodels/rest';
import { MISSION_ID } from './select';
import type { Mark } from './types';

/** Metres from the feet. */
const REACH = 1.9;
const CASES = MISSION_ID === 'outpost' || MISSION_ID === 'foreclosure';
const SPIN = CASES ? 0.68 : 1.1;
const BOB_HEIGHT = 0.9;
const STAND_HEIGHT = 0.63;
const COLOR = '#ffc14a';

const _v = new THREE.Vector3();

interface Rack {
  weapon: WeaponId;
  mods?: readonly ModId[];
  label?: string;
  hidden?: boolean;
  mesh: THREE.Mesh;
  focus?: 'shanties' | 'wall';
  pinned?: boolean;
  unmark: () => void;
  took: () => void;
}

const FIELD_KITS: Partial<Record<WeaponId, Rack['focus']>> = { satchel: 'shanties', rocket: 'wall' };

function equipmentCase(ctx: Ctx, field = false): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.36, 0.46), ctx.render.materials.world(field ? 'steelDark' : 'panel'));
  // A sealed equipment case with a lit seam and twin straps. Share the
  // geometry so each pickup still has just one resource to release.
  const seam = new THREE.Mesh(mesh.geometry, ctx.render.materials.world(field ? 'emissiveCyan' : 'emissiveOrange'));
  seam.scale.set(1.017, 0.115, 1.06);
  seam.position.y = 0.05;
  mesh.add(seam);
  for (const side of [-1, 1]) {
    const band = new THREE.Mesh(mesh.geometry, ctx.render.materials.world(field ? 'rubber' : 'steelDark'));
    band.scale.set(0.095, 1.12, 1.12);
    band.position.x = 0.43 * side;
    mesh.add(band);
  }
  const handle = new THREE.Mesh(mesh.geometry, ctx.render.materials.world('steel'));
  handle.scale.set(0.26, 0.23, 0.18);
  handle.position.y = 0.214;
  mesh.add(handle);
  return mesh;
}

// Holdfast's equipment is set down on a lit supply stand. The clone shares the
// player's cached art. Only the stand geometry belongs to this rack.
function fieldKit(ctx: Ctx, weapon: WeaponId, mods?: readonly ModId[]): THREE.Mesh {
  const mesh = equipmentCase(ctx, true);
  mesh.name = 'field-kit:' + weapon;
  const def = (ctx.viewmodel as unknown as { allDefs?: Record<string, ViewDef> } | undefined)?.allDefs?.[weapon];
  if (def) {
    const { root, size } = restingModel(weapon, def);
    dressModel(root, def, new Set(mods));
    root.scale.setScalar((weapon === 'rocket' ? 1.42 : 0.77) / Math.max(0.1, size));
    root.rotation.y = Math.PI / 2;
    const box = new THREE.Box3().setFromObject(root);
    root.position.y = 0.26 - box.min.y;
    mesh.add(root);
  }
  for (const side of [-1, 1]) {
    // The tube sits in two padded saddles above the case latches.
    if (weapon === 'rocket') {
      const saddle = new THREE.Mesh(mesh.geometry, ctx.render.materials.world('rubber'));
      saddle.scale.set(0.085, 0.58, 0.52);
      saddle.position.set(0.34 * side, 0.277, 0);
      mesh.add(saddle);
    }
    const upright = new THREE.Mesh(mesh.geometry, ctx.render.materials.world('steelDark'));
    upright.scale.set(0.064, 1.28, 0.76);
    upright.position.set(0.47 * side, -0.40, 0);
    mesh.add(upright);
    const light = new THREE.Mesh(mesh.geometry, ctx.render.materials.world('emissiveCyan'));
    light.scale.set(0.045, 0.38, 1.15);
    light.position.set(0.51 * side, 0.04, 0);
    mesh.add(light);
  }
  return mesh;
}

export class Racks {
  private readonly racks: Rack[] = [];

  private focus: string | undefined;
  constructor(private readonly ctx: Ctx, private readonly mission = MISSION_ID) {}

  /** Keep the active field kit visible without leaving a pointer back to
   * the flats once the player has gone through the gate. */
  guide(objective?: string): void {
    this.focus = objective;
    for (const rack of this.racks) if (rack.focus) this.mark(rack);
  }

  private mark(rack: Rack): void {
    if (rack.hidden) return;
    const pinned = !!rack.focus && this.focus === rack.focus;
    if (pinned === rack.pinned) return;
    rack.unmark();
    rack.pinned = pinned;
    const point = rack.mesh.position.clone();
    if (rack.focus) point.y += 1.1;
    rack.unmark = this.ctx.hud.marker(point, rack.label ?? WEAPONS[rack.weapon].name, rack.focus ? '#53f1fe' : undefined, pinned, 'gun');
  }

  add(weapon: WeaponId, at: Mark, took: () => void, mods?: readonly ModId[], label?: string, hidden?: boolean): void {
    const { ctx } = this;
    const focus = this.mission === 'foreclosure' && !hidden ? FIELD_KITS[weapon] : undefined;
    const mesh = focus ? fieldKit(ctx, weapon, mods) : CASES ? equipmentCase(ctx)
      : new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.26, 0.3), ctx.render.materials.world('emissiveOrange'));
    mesh.position.set(at.at[0], at.at[1] + (focus ? STAND_HEIGHT : BOB_HEIGHT), at.at[2]);
    if (focus) mesh.rotation.y = at.yaw ?? 0;
    ctx.render.scene.add(mesh);
    const rack: Rack = { weapon, mods, label, hidden, mesh, took, focus, unmark: () => {} };
    this.racks.push(rack);
    this.mark(rack);
  }

  update(dt: number): void {
    const { ctx } = this;
    for (let i = this.racks.length - 1; i >= 0; i--) {
      const rack = this.racks[i]!;
      if (!rack.focus) rack.mesh.rotation.y += SPIN * dt;
      _v.copy(rack.mesh.position);
      _v.y -= rack.focus ? STAND_HEIGHT : BOB_HEIGHT;
      if (_v.distanceTo(ctx.player.position) > REACH) continue;
      this.remove(i);
      ctx.weapons.give(rack.weapon);
      if (rack.mods) {
        for (const mod of rack.mods) {
          ctx.weapons.grantMod?.(mod);
          ctx.weapons.fitMod?.(mod, true);
        }
        const a = ctx.weapons.ammo(rack.weapon);
        a.mag = a.magSize;
      }
      ctx.weapons.switchTo(rack.weapon);
      ctx.fx.pickupSparkle(_v, COLOR);
      const tearOff = !!rack.label && /tear|rip|pintle|hinge/i.test(rack.label);
      ctx.audio.play(tearOff ? 'metal_clang' : 'pickup_generic');
      if (tearOff) {
        ctx.audio.play('minigun_spinup');
        ctx.hud.feed?.(`${WEAPONS[rack.weapon].name} TORN OFF DOOR MOUNT`, COLOR);
      } else if (rack.focus) {
        ctx.hud.feed?.(`${rack.label ?? WEAPONS[rack.weapon].name} EQUIPPED`, '#53f1fe');
      } else if (rack.hidden) {
        ctx.hud.feed?.(`SECRET CACHE: ${rack.label ?? WEAPONS[rack.weapon].name}`, COLOR);
      }
      rack.took();
    }
  }

  /** Co-op: a teammate took this one. It goes from here with no pickup of its own, and what it meant is handed back. */
  pull(weapon: WeaponId): (() => void) | null {
    const index = this.racks.findIndex(r => r.weapon === weapon);
    if (index < 0) return null;
    const { took } = this.racks[index]!;
    this.remove(index);
    return took;
  }

  private remove(index: number): void {
    const rack = this.racks[index]!;
    rack.unmark();
    rack.mesh.removeFromParent();
    rack.mesh.geometry.dispose();
    this.racks.splice(index, 1);
  }

  reset(): void {
    this.focus = undefined;
    while (this.racks.length > 0) this.remove(this.racks.length - 1);
  }
}
