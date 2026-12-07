/**
 * The Range terminal's guns and fortifications (docs/notes/proving-ground.md, "Range"), wrapped from here so neither
 * src/vehicles/emplacement.ts nor src/campaign/crossfire/baseDefense.ts changes:
 *
 * - Player emplacements (`Emplacements.place`) on the three hex gun pads. The game never takes one away again, so
 *   `removeEmplacement` does it from outside: off the gun list and its hit map, colliders out of the physics world, meshes out of
 *   the scene and freed.
 * - Enemy fortifications (`BaseDefenseSystem.addSite`, a mortar pit or a flak tower) on the 150 m and 300 m pads. "Holding" keeps
 *   a site's fire cooldown from running out, so it tracks but never fires; "live" lets it count down as usual.
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import type * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { BASE_DEFENSE_SPECS, BaseDefenseSystem, type BaseDefenseKind, type BaseDefenseSite } from '../../campaign/crossfire/baseDefense';
import type { Emplacement, EmplacementKind, Emplacements } from '../../vehicles/emplacement';

/** What `Emplacements` and `Emplacement` keep to themselves that a removal has to reach. */
interface GunsInside {
  byHandle?: Map<number, unknown>;
}
interface GunInside {
  guns?: Map<unknown, { dispose(): void }>;
  root: THREE.Group;
  controller: { dispose(): void } | null;
}

/** The player's emplacements: progression's call-in manager owns them (the lab's spawner reaches them the same way). */
export function playerGuns(ctx: Ctx): Emplacements | null {
  const p = ctx.progression as unknown as { callInsManager?: { emplacements?: Emplacements } };
  return p.callInsManager?.emplacements ?? null;
}

/**
 * Takes `emp` out of the game for good: anyone on it is put off (`clear`), then it leaves the list the guns update from and the
 * map hits are routed by, its two colliders leave the physics world, and its meshes leave the scene with their geometry freed.
 */
export function removeEmplacement(ctx: Ctx, guns: Emplacements, emp: Emplacement): void {
  emp.clear();
  const i = guns.all.indexOf(emp);
  if (i >= 0) guns.all.splice(i, 1);
  const map = (guns as unknown as GunsInside).byHandle;
  for (const part of ['shield', 'body'] as const) {
    const c: RAPIER.Collider = emp.colliderFor(part);
    map?.delete(c.handle);
    if (ctx.physics.world.getCollider(c.handle)) ctx.physics.world.removeCollider(c, false);
  }
  const inside = emp as unknown as GunInside;
  inside.controller?.dispose();
  for (const gun of inside.guns?.values() ?? []) gun.dispose();
  inside.guns?.clear();
  inside.root.removeFromParent();
  inside.root.traverse(o => (o as THREE.Mesh).geometry?.dispose());
}

export const GUN_KINDS: readonly EmplacementKind[] = ['mg', 'mortar', 'aa', 'gl'];
export const GUN_LABEL: Readonly<Record<EmplacementKind, string>> = { mg: 'Mounted gun', mortar: 'Mortar', aa: 'AA gun', gl: 'Grenade launcher' };

// --- Fortifications ---------------------------------------------------------------------------------------------

export type FortKind = Extract<BaseDefenseKind, 'mortar_pit' | 'flak_tower'>;
export const FORT_KINDS: readonly FortKind[] = ['mortar_pit', 'flak_tower'];
export const FORT_LABEL: Readonly<Record<FortKind, string>> = { mortar_pit: 'Mortar pit', flak_tower: 'Flak tower' };
/**
 * A range mortar pit reaches the firing line from the 300 m pad too (its Crossfire range is 240 m). The flak tower keeps its own
 * 480 m and, as in Crossfire, fires only at aircraft (the player above 10 m, or flying).
 */
export const RANGE_MORTAR_REACH = 420;
/** While holding, a site's cooldown is kept at least this long; let go, it fires within this. */
const HOLD_COOLDOWN = 0.6;

export interface FortSlot {
  site: BaseDefenseSite | null;
  kind: FortKind | null;
  live: boolean;
}

export class Fortifications {
  private system: BaseDefenseSystem | null = null;
  readonly slots: FortSlot[];

  constructor(private readonly ctx: Ctx, pads: number) {
    this.slots = Array.from({ length: pads }, () => ({ site: null, kind: null, live: false }));
  }

  /** The defence system, made on first use; it registers itself as a target for every weapon (`addExtra`). */
  private get defense(): BaseDefenseSystem {
    this.system ??= new BaseDefenseSystem(this.ctx);
    return this.system;
  }

  /** `kind` on pad `i` at `at`, facing `yaw`, live or holding. Anything already on the pad goes first. */
  place(i: number, kind: FortKind, at: readonly [number, number, number], yaw: number, live: boolean): BaseDefenseSite {
    this.remove(i);
    const site = this.defense.addSite({
      id: `range_fort_${i}`,
      kind,
      position: at,
      yaw,
      range: kind === 'mortar_pit' ? RANGE_MORTAR_REACH : BASE_DEFENSE_SPECS[kind].range,
    });
    const slot = this.slots[i]!;
    slot.site = site;
    slot.kind = kind;
    slot.live = live;
    if (!live) site.fireCooldown = Math.max(site.fireCooldown, HOLD_COOLDOWN);
    return site;
  }

  setLive(i: number, live: boolean): void {
    const slot = this.slots[i];
    if (!slot) return;
    slot.live = live;
    if (live && slot.site) slot.site.fireCooldown = Math.min(slot.site.fireCooldown, HOLD_COOLDOWN);
  }

  remove(i: number): void {
    const slot = this.slots[i];
    if (!slot?.site) return;
    const sites = this.system?.sites;
    const at = sites ? sites.indexOf(slot.site) : -1;
    if (at >= 0) sites!.splice(at, 1);
    slot.site.dispose();
    slot.site = null;
    slot.kind = null;
  }

  /** Every site, and every shell and missile still in the air. */
  clear(): void {
    for (const slot of this.slots) {
      slot.site = null;
      slot.kind = null;
      slot.live = false;
    }
    this.system?.clear();
  }

  get count(): number {
    let n = 0;
    for (const s of this.slots) if (s.site) n++;
    return n;
  }

  /** Once a frame: holding sites keep their cooldown up, then the system runs (aim, fire, shells in flight). */
  update(dt: number): void {
    const sys = this.system;
    if (!sys) return;
    for (const slot of this.slots) {
      if (slot.site && !slot.live && slot.site.fireCooldown < HOLD_COOLDOWN) slot.site.fireCooldown = HOLD_COOLDOWN;
    }
    sys.update(dt);
  }
}
