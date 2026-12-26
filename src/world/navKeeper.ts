/**
 * Keeps the walking graph true while a framed building comes down (docs/notes/world.md, "The Office comes apart"). A lost floor
 * is blocked the moment it goes (destruction.ts). What opened up, a breach or a way over rubble, needs a new sample: this takes
 * one a few rows a frame beside the live graph, lets the flow field settle on it, then swaps. Only the map's own colliders,
 * what is left of the building and its rubble count as ground; props, doors and gates stay the blockers they were.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsSystem } from '../core/contracts';
import type { FramedBuilding } from './framedBuilding';
import { NavGraph, type DesignatedLink, type NavBuildOptions } from './nav';
import type { StructuralNode } from './destruction';

/** Steps of a sample per frame: rows of columns first, then blocks of a thousand nodes. */
const ROWS = 1;
const BLOCKS = 2;
/** Seconds the building has to be still before a sample, and the longest one waits while it is not. */
const STILL = 0.4;
const PATIENCE = 3;

export interface NavRecipe { bounds: THREE.Box3; links: readonly DesignatedLink[]; hub: THREE.Vector3; options?: NavBuildOptions }

export class NavKeeper {
  private readonly whole: NavGraph;
  private readonly blocked: Uint8Array;
  private next: NavGraph | null = null;
  private work: Generator<number, unknown> | null = null;
  /** Floors that were gone when the sample began: their blockers end with the old graph. */
  private lost: StructuralNode[] = [];
  private since = 0;
  private touched = false;

  /** Call after the first sample, before anything that is not the map itself has a collider. */
  static colliders(physics: PhysicsSystem): number[] {
    const out: number[] = [];
    physics.world.forEachCollider(c => { out.push(c.handle); });
    return out;
  }

  /** `changed` runs after every swap, and after a reset with `whole` set. */
  constructor(
    private readonly physics: PhysicsSystem, private readonly nav: NavGraph, private readonly recipe: NavRecipe,
    private readonly original: ReadonlySet<number>, private readonly current: () => FramedBuilding, private readonly changed: (whole: boolean) => void,
  ) {
    this.whole = Object.assign(new NavGraph(physics), nav);
    this.blocked = nav.blocked.slice();
  }

  /** A reset builds the cluster again, so it is looked up. */
  private get building(): FramedBuilding { return this.current(); }

  private readonly solid = (c: RAPIER.Collider): boolean => this.original.has(c.handle) || this.building.holds(c);

  update(dt: number): void {
    const { building, nav } = this;
    if (this.work) {
      const steps = this.next!.nodeCount ? BLOCKS : ROWS;
      for (let i = 0; i < steps && this.work; i++) if (this.work.next().done) {
        this.work = null;
        this.next!.carry(nav);
      }
      return;
    }
    if (this.next) {
      const next = this.next;
      next.follow(nav);
      next.update();
      if (next.settled || !next.hasGoal) this.swap(next);
      return;
    }
    if (!building.navStale) return;
    this.since += dt;
    if (this.since < PATIENCE && (building.stillFor < STILL || !building.idle)) return;
    this.start();
  }

  private start(): void {
    this.touched = true;
    this.building.navStale = false;
    this.since = 0;
    this.lost = this.building.cluster.nodes.filter(n => n.navBlocked);
    this.next = new NavGraph(this.physics);
    const { bounds, links, hub, options } = this.recipe;
    this.work = this.next.sample(bounds, links, hub, options, this.solid);
  }

  private swap(next: NavGraph): void {
    this.building.reopen(this.lost);
    this.lost = [];
    this.nav.adopt(next);
    this.next = null;
    this.changed(false);
  }

  /** Finishes whatever is under way at once. For tests. */
  finish(): void {
    if (!this.next) { if (!this.building.navStale) return; this.start(); }
    while (this.work) if (this.work.next().done) { this.work = null; this.next!.carry(this.nav); }
    this.next!.follow(this.nav);
    if (this.next!.hasGoal) this.next!.settle();
    this.swap(this.next!);
    // What came down while that was being sampled is not in it.
    if (this.building.navStale) this.finish();
  }

  /** The graph as it was built. Call once every door, prop and wall is back. */
  reset(): void {
    if (!this.touched && !this.building.navStale) return;
    this.work = null;
    this.next = null;
    this.lost = [];
    this.since = 0;
    this.touched = this.building.navStale = false;
    this.nav.restore(this.whole, this.blocked);
    this.changed(true);
  }
}
