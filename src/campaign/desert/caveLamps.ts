/**
 * The Salt Cave's light is the garrison's, and it can be taken from them. Seven miners' lamps hang down the middle of it. Shoot one and the
 * cave is that much darker; Quist throws the breaker on four of them himself when the player reaches the middle. In the dark the men at the
 * far end stop waiting and come (`dr:cave_dark`): the player has a thermal chip, and they have numbers.
 *
 * The lamps are baked into the map's light, so what goes is the cave's share of all of it, and only for eyes that are in the cave.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Ctx } from '../../core/contracts';
import { damp } from '../../core/math';
import type { MissionRunner } from '../runner';

/** Where `cave.ts` hangs them. */
export const CAVE_LAMPS: readonly (readonly [number, number, number])[] = [
  [0, 4.1, -152], [-2.5, 4.2, -160], [2.5, 4.2, -168], [0, 4.2, -176], [-2.5, 4.2, -184], [2.5, 4.2, -192], [0, 4.1, -198],
];
/** Lamps out before they come for him in the dark. */
export const DARK_AT = 4;
/** Share of the cave's light with every lamp out. Not nothing: a man without the chip has to find the wall. */
const LEAST = 0.13;
const CUT_GAP = 0.42;
/** The breaker's own four, middle outwards. */
const BREAKER = [3, 4, 2, 5] as const;

const _v = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);

export class CaveLamps {
  private readonly out = CAVE_LAMPS.map(() => false);
  private readonly colliders: (RAPIER.Collider | null)[] = [];
  private readonly shades: THREE.Mesh[] = [];
  private on = false;
  private light = 1;
  private cutAt = -1;
  private cutIn = 0;
  private told = false;
  private prev: ((collider: RAPIER.Collider, amount: number, source: string) => boolean) | null = null;

  constructor(private readonly ctx: Ctx, private readonly runner: MissionRunner) {}

  get lampsOut(): number { return this.out.filter(Boolean).length; }
  get level(): number { return this.light; }

  private readonly onHit = (collider: RAPIER.Collider, amount: number, source: string): boolean => {
    const i = this.colliders.findIndex(c => c?.handle === collider.handle);
    if (i < 0) return this.prev?.(collider, amount, source) ?? false;
    this.break(i, true);
    return true;
  };

  start(): void {
    if (this.on) return;
    this.on = true;
    const { physics, world, render } = this.ctx;
    for (const [x, y, z] of CAVE_LAMPS) {
      this.colliders.push(physics?.addStaticBox?.(_v.set(x, y, z), new THREE.Vector3(0.36, 0.22, 0.36), null, 'metal') ?? null);
      // A dead lamp's glass, over the map's lit one.
      const shade = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.29, 0.37), new THREE.MeshStandardMaterial({ color: '#15110d', roughness: 0.35, metalness: 0.2 }));
      shade.position.set(x, y - 0.06, z);
      shade.visible = false;
      render.scene.add(shade);
      this.shades.push(shade);
    }
    const objects = world?.objects;
    if (objects) {
      this.prev = objects.colliderHitHandler ?? null;
      objects.colliderHitHandler = this.onHit;
    }
  }

  /** The breaker goes: four of them, one after another, from the middle out. */
  cut(): void {
    if (!this.on || this.cutAt >= 0) return;
    this.cutAt = 0;
    this.cutIn = 0;
    this.ctx.audio?.play?.('lights_out', { volume: 0.9 });
  }

  break(i: number, shot: boolean): void {
    if (this.out[i]) return;
    this.out[i] = true;
    const [x, y, z] = CAVE_LAMPS[i]!;
    _v.set(x, y, z);
    this.shades[i]!.visible = true;
    const c = this.colliders[i];
    if (c) this.ctx.physics?.world?.removeCollider(c, false);
    this.colliders[i] = null;
    this.ctx.fx?.sparks?.(_v, _down, shot ? 20 : 9, 0xffc070);
    this.ctx.render.lights?.flash?.(_v, 0xffb060, 8, 9, 0.12);
    if (shot) this.ctx.audio?.play?.('glass_break', { position: _v, volume: 0.8 });
    if (this.told || this.lampsOut < DARK_AT) return;
    this.told = true;
    this.runner.signal('dr:cave_dark');
  }

  update(dt: number): void {
    if (!this.on) return;
    if (this.cutAt >= 0 && this.cutAt < BREAKER.length) {
      this.cutIn -= dt;
      if (this.cutIn <= 0) {
        this.cutIn = CUT_GAP;
        this.break(BREAKER[this.cutAt++]!, false);
      }
    }
    const p = this.ctx.player.position;
    const inside = p.z < -150.5 && p.z > -200.5 && Math.abs(p.x) < 14 && p.y < 3.5;
    const share = this.lampsOut / CAVE_LAMPS.length;
    const want = inside ? 1 - (1 - LEAST) * share : 1;
    this.light = Math.abs(want - this.light) < 0.004 ? want : damp(this.light, want, inside ? 5 : 9, dt);
    this.ctx.render.setBakedLightScale?.(this.light);
  }

  clear(): void {
    if (!this.on) return;
    this.on = false;
    const objects = this.ctx.world?.objects;
    if (objects?.colliderHitHandler === this.onHit) objects.colliderHitHandler = this.prev;
    this.prev = null;
    for (const c of this.colliders) if (c) this.ctx.physics?.world?.removeCollider(c, false);
    for (const s of this.shades) {
      s.removeFromParent();
      s.geometry.dispose();
      (s.material as THREE.Material).dispose();
    }
    this.colliders.length = this.shades.length = 0;
    this.out.fill(false);
    this.told = false;
    this.cutAt = -1;
    this.light = 1;
    this.ctx.render.setBakedLightScale?.(1);
  }
}
