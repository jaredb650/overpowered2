/**
 * Shared through-wall enemy highlighting & target-box bracket vision.
 *
 * Used by both:
 *  - Vehicles, aircraft, turrets and the Distraint Frame (`VehicleVision`, `GunnerSeat`, `GunnerHud`)
 *  - The toggleable on-foot **Thermal** brain chip (`src/contracts/chips.ts`, `src/ui/hud/tags.ts`)
 *
 * Reuses the `.gn-tags` / `.gn-tag` corner-bracket styling (`src/vehicles/gunner.css`) and Sonar's
 * red-alive / grey-dead readout (`SONAR_ALIVE_DOWN_COLOR` / `SONAR_DEAD_COLOR`) with zero per-frame allocations.
 */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import {
  isEnemyDowned,
  SONAR_ALIVE_DOWN_COLOR,
  SONAR_DEAD_COLOR,
  type CorpseEntry,
} from '../contracts/sonar';
import { div, Flag, Shown } from '../ui/dom';

/**
 * Toggleable enemy highlighting & target-box vision while seated in vehicles, aircraft, turrets and the Distraint Frame.
 * Controlled by the in-vehicle toggle key (V) and synced with Settings -> HUD (`vehicleVision`).
 */
export const VehicleVision = {
  enabled: true,
};

export const MAX_ENEMY_BRACKETS = 48;

export interface VisionHeatSources {
  readonly hot: readonly THREE.Object3D[];
  readonly warm: readonly THREE.Object3D[];
}

export interface EnemyVisionHighlightOptions {
  /** Standing alive enemy outline colour. */
  enemyColor: THREE.ColorRepresentation;
  /** Outline strength 0..1 (default 1). */
  strength?: number;
  /** Un-occluded visible fill tint 0..1 (default 0). */
  visibleFill?: number;
  /** Prisoner UIDs highlighted separately (used by vehicle seats). */
  prisoners?: ReadonlySet<number>;
  prisonerColor?: THREE.ColorRepresentation;
  prisonerStrength?: number;
  /**
   * When true, applies the Sonar dead-or-alive readout:
   *  - Ragdolled / downed / rising alive enemies highlight RED (`downedColor`)
   *  - Dead corpses in `corpses` highlight muted GREY (`deadColor`)
   */
  deadOrAlive?: boolean;
  downedColor?: THREE.ColorRepresentation;
  downedVisibleFill?: number;
  corpses?: readonly CorpseEntry[];
  deadColor?: THREE.ColorRepresentation;
  deadStrength?: number;
  deadVisibleFill?: number;
  /** Optional environmental thermal sources (powered bulbs, security cameras, breakers). */
  sources?: VisionHeatSources | null;
}

const _lit: THREE.Object3D[] = [];
const _downed: THREE.Object3D[] = [];
const _held: THREE.Object3D[] = [];
const _dead: THREE.Object3D[] = [];
const _aliveMeshes = new Set<THREE.Object3D>();
const _proj = new THREE.Vector3();

const SOURCE_HOT_COLOR = '#ffb85c';
const SOURCE_WARM_COLOR = '#c48642';

/**
 * Outlines enemies through walls via `RenderSystem.highlight`, shared by vehicle gunner seats
 * and the on-foot Thermal brain chip.
 */
export function highlightEnemyVision(ctx: Ctx, opts: EnemyVisionHighlightOptions): void {
  const { enemies, render } = ctx;
  const { prisoners, deadOrAlive, corpses, sources } = opts;
  const strength = opts.strength ?? 1;
  const visibleFill = opts.visibleFill ?? 0;

  _lit.length = 0;
  _downed.length = 0;
  _held.length = 0;
  _dead.length = 0;
  _aliveMeshes.clear();

  for (const e of enemies.alive) {
    const mesh = e.char.mesh;
    _aliveMeshes.add(mesh);
    if (prisoners?.has(e.uid)) {
      _held.push(mesh);
    } else if (deadOrAlive && isEnemyDowned(ctx, e)) {
      _downed.push(mesh);
    } else {
      _lit.push(mesh);
    }
  }

  if (_lit.length > 0 || (_downed.length === 0 && _held.length === 0 && _dead.length === 0)) {
    render.highlight(_lit, opts.enemyColor, strength, visibleFill);
  }
  if (_downed.length > 0) {
    render.highlight(
      _downed,
      opts.downedColor ?? SONAR_ALIVE_DOWN_COLOR,
      strength,
      opts.downedVisibleFill ?? 0.34,
    );
  }
  if (_held.length > 0) {
    render.highlight(_held, opts.prisonerColor ?? '#b9c8d2', opts.prisonerStrength ?? 0.8);
  }
  if (deadOrAlive && corpses && corpses.length > 0) {
    for (const c of corpses) {
      if (_aliveMeshes.has(c.mesh) || !c.mesh.visible) continue;
      _dead.push(c.mesh);
    }
    if (_dead.length > 0) {
      render.highlight(
        _dead,
        opts.deadColor ?? SONAR_DEAD_COLOR,
        opts.deadStrength ?? 0.65,
        opts.deadVisibleFill ?? 0.14,
      );
    }
  }
  if (sources) {
    if (sources.hot.length > 0) render.highlight(sources.hot, SOURCE_HOT_COLOR, 0.65, 0.2);
    if (sources.warm.length > 0) render.highlight(sources.warm, SOURCE_WARM_COLOR, 0.4, 0.1);
  }
}

class EnemyBracket {
  readonly el: HTMLElement;
  private readonly shown: Shown;
  private readonly held: Flag;
  private readonly boss: Flag;
  private readonly downed: Flag;
  private readonly dead: Flag;
  private x = NaN;
  private y = NaN;

  constructor() {
    this.el = div('gn-tag');
    this.shown = new Shown(this.el, 'block');
    this.held = new Flag(this.el, 'held');
    this.boss = new Flag(this.el, 'boss');
    this.downed = new Flag(this.el, 'downed');
    this.dead = new Flag(this.el, 'dead');
    this.shown.set(false);
  }

  place(x: number, y: number, held: boolean, boss: boolean, downed: boolean, dead: boolean): void {
    this.shown.set(true);
    this.held.set(held);
    this.boss.set(boss);
    this.downed.set(downed);
    this.dead.set(dead);
    const px = Math.round(x);
    const py = Math.round(y);
    if (px === this.x && py === this.y) return;
    this.x = px;
    this.y = py;
    this.el.style.transform = `translate3d(${px}px,${py}px,0)`;
  }

  hide(): void {
    this.shown.set(false);
  }
}

export interface EnemyBracketUpdateOptions {
  /** Whether enemy target brackets should show this frame. */
  show: boolean;
  /** Viewport width in CSS pixels. */
  width: number;
  /** Viewport height in CSS pixels. */
  height: number;
  /** Prisoner UIDs drawn dimmed (`.held`), used by vehicle seats. */
  prisoners?: ReadonlySet<number>;
  /** When true, marks downed/ragdolled alive enemies `.downed` (RED) and dead corpses `.dead` (GREY). */
  deadOrAlive?: boolean;
  /** Recently killed corpse entries from `Sonar.readCorpses()`. */
  corpses?: readonly CorpseEntry[];
}

/**
 * Pooled screen-space target corner brackets (`.gn-tag`), shared by `GunnerHud` (vehicles)
 * and `TagHud` (on-foot Thermal brain chip).
 */
export class EnemyBracketPool {
  readonly el: HTMLElement;
  private readonly tags: EnemyBracket[] = [];

  constructor(parent?: HTMLElement, maxTags = MAX_ENEMY_BRACKETS) {
    this.el = parent ?? div('gn-tags thermal-tags');
    for (let i = 0; i < maxTags; i++) {
      const tag = new EnemyBracket();
      this.tags.push(tag);
      this.el.append(tag.el);
    }
  }

  update(ctx: Ctx, opts: EnemyBracketUpdateOptions): void {
    if (!opts.show) {
      this.hideAll();
      return;
    }
    const { enemies, render } = ctx;
    const camera = render.camera;
    const { width, height, prisoners, deadOrAlive, corpses } = opts;
    const max = this.tags.length;
    let used = 0;

    if (deadOrAlive && corpses && corpses.length > 0) _aliveMeshes.clear();

    for (const e of enemies.alive) {
      if (deadOrAlive && corpses && corpses.length > 0) _aliveMeshes.add(e.char.mesh);
      if (used >= max) continue;
      _proj.copy(e.center).project(camera);
      if (_proj.z < -1 || _proj.z > 1 || Math.abs(_proj.x) > 1 || Math.abs(_proj.y) > 1) continue;
      const isHeld = prisoners?.has(e.uid) ?? false;
      const isDowned = !!deadOrAlive && !isHeld && isEnemyDowned(ctx, e);
      this.tags[used++]!.place(
        (_proj.x * 0.5 + 0.5) * width,
        (0.5 - _proj.y * 0.5) * height,
        isHeld,
        e.isBoss,
        isDowned,
        false,
      );
    }

    if (deadOrAlive && corpses && corpses.length > 0 && used < max) {
      for (const c of corpses) {
        if (used >= max) break;
        if (_aliveMeshes.has(c.mesh) || !c.mesh.visible) continue;
        _proj.copy(c.pos);
        _proj.y += 0.45;
        _proj.project(camera);
        if (_proj.z < -1 || _proj.z > 1 || Math.abs(_proj.x) > 1 || Math.abs(_proj.y) > 1) continue;
        this.tags[used++]!.place(
          (_proj.x * 0.5 + 0.5) * width,
          (0.5 - _proj.y * 0.5) * height,
          false,
          false,
          false,
          true,
        );
      }
    }

    for (let i = used; i < max; i++) this.tags[i]!.hide();
  }

  hideAll(): void {
    for (let i = 0; i < this.tags.length; i++) this.tags[i]!.hide();
  }
}
