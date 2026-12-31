/** The map as a system: runs the build pipeline for the selected map, then ticks objects and the nav flow field. */
import { shareAcrossMeshes } from '../render/drawList';
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type {
  Ctx, MapZone, MinimapData, NavQuery, SpawnPoint, WorldMaterialName, WorldSystem,
} from '../core/contracts';
import type { Atmosphere } from '../render/Sky';
import { Kit } from './kit/kit';
import type { Mat } from './kit/geo';
import { buildSignMaterial, resetSignAtlas } from './kit/signs';
import { rainOnGlass } from './kit/rainGlass';
import { buildFoliageMaterial, foliageShadow } from './kit/foliage';
import { buildNeonMaterial, resetNeonAtlas } from './kit/neonSign';
import { buildPlywoodMaterial, buildStencilMaterial, resetStencilAtlas } from './kit/stencil';
import { type MapDef, selectMap } from './map/maps';
import { MapSpec } from './map/spec';
import { NavGraph, type NavBuildStats } from './nav';
import { NavKeeper } from './navKeeper';
import { registerDestructionNavProxies } from './destruction';
import { StructuralSkin } from './structuralSkin';
import { Objects } from './objects';
import { CG } from '../core/contracts';
import { groups } from '../physics/Physics';
import { restoreMap } from './restore';
import { buildSpawns } from './spawns';
import { drawMinimap } from './minimap';

/** Plain stand-ins so a sandbox with a stubbed renderer still gets a usable world. */
const FALLBACK: Partial<Record<Mat, [number, number?, number?, number?]>> = {
  concrete: [0x6f7782], concreteDark: [0x444b55], asphalt: [0x2c3036], steel: [0x7c8894, 0.7, 0.45], steelDark: [0x39414b, 0.7, 0.5],
  rust: [0x4f4640, 0.4], grate: [0x3b4249, 0.7], hazard: [0x8a8f97], panel: [0x59626e, 0.3], tile: [0x77808c, 0.1, 0.25], dirt: [0x3d3b39],
  glass: [0x8fb5c9, 0.1, 0.1], rubber: [0x17191c], paintRed: [0xa32a24], paintYellow: [0xa38a24], paintWhite: [0xb9c1cc],
  plaster: [0xdcdcd8, 0, 0.92], carpet: [0x9aa0a8, 0, 1],
};
const FALLBACK_EMISSIVE: Partial<Record<Mat, number>> = {
  emissiveCyan: 0x4fd7ff, emissiveMagenta: 0xe24bff, emissiveOrange: 0xff7a26, emissiveRed: 0xff2a24, emissiveWhite: 0xdce9ff, lava: 0xff5a14,
  emissiveDim: 0x6a5a46, screen: 0x3c5c6a, neon: 0x38e8ff,
};

export class World implements WorldSystem {
  private _def: MapDef | null;
  readonly bounds = new THREE.Box3();
  zones: MapZone[] = [];
  playerSpawns: { position: THREE.Vector3; yaw: number }[] = [];
  spawnPoints: SpawnPoint[] = [];
  pickupSpots: THREE.Vector3[] = [];
  get stashes() { return this.spec.stashes; }
  readonly navGraph: NavGraph;
  minimap!: MinimapData;
  readonly spec = new MapSpec();
  objects!: Objects;
  /** Build timings and sizes, for the sandbox. */
  readonly report: Record<string, number | string> = {};
  group: THREE.Group | null = null;
  private fragile: THREE.Group | null = null;
  private readonly materials = new Map<Mat, THREE.Material>();
  private ownMaterials: Partial<Record<Mat, () => THREE.Material>> | null = null;
  private keeper: NavKeeper | null = null;
  /** Where the map put its spawns and pickups, for when the floor under one has gone. */
  private spots: { at: THREE.Vector3; from: THREE.Vector3 }[] = [];

  constructor(private readonly ctx: Ctx, def?: MapDef) {
    this._def = def ?? null;
    if (def) this.bounds.copy(def.bounds);
    this.navGraph = new NavGraph(ctx.physics);
  }

  get def(): MapDef {
    if (!this._def) throw new Error('World.def read before map loaded; use createWorld() or await world.build()');
    return this._def;
  }

  get flightBounds(): THREE.Box3 | undefined {
    return this._def?.flightBounds;
  }

  get nav(): NavQuery {
    return this.navGraph;
  }

  private material = (name: Mat): THREE.Material => {
    let m = this.materials.get(name);
    if (m) return m;
    const own = (this.ownMaterials ??= this._def?.materials?.(this.ctx) ?? {})[name];
    if (own) m = own();
    else if (name === 'display') return this.material('screen');
    else if (name === 'signs') {
      m = buildSignMaterial(this.ctx);
      // A sun as strong as a look's would bleach a lit sign that faces it.
      if (this._def?.look?.sun && m instanceof THREE.MeshStandardMaterial) {
        m.color.setScalar(0.1);
        m.roughness = 1;
      }
    }
    else if (name === 'foliage') m = buildFoliageMaterial(this.ctx, !!this._def?.look);
    else if (name === 'neon') m = buildNeonMaterial(this.ctx);
    else if (name === 'stencil') m = buildStencilMaterial(this.ctx);
    else if (name === 'plywood') m = buildPlywoodMaterial(this.ctx);
    else {
      const lib = this.ctx.render.materials?.world?.(name as WorldMaterialName);
      if (lib instanceof THREE.MeshStandardMaterial) {
        // A private variant: baked AO lives in vertex colours, but other systems put the shared library
        // materials on geometry with no colour attribute, which would render black if the flag were global.
        const variant = lib.clone();
        // three resets these on a copy.
        variant.defines = { ...lib.defines };
        const key = lib.customProgramCacheKey;
        variant.onBeforeCompile = lib.onBeforeCompile;
        variant.customProgramCacheKey = () => `${key.call(lib)}:baked`;
        if (name === 'glass' && this._def?.look?.rain === 1) rainOnGlass(variant);
        // On merged walls, instanced props and furniture alike.
        m = shareAcrossMeshes(variant);
      } else {
        const e = FALLBACK_EMISSIVE[name];
        const f = FALLBACK[name] ?? [0x888888];
        m = e !== undefined
          ? new THREE.MeshBasicMaterial({ color: new THREE.Color(e).multiplyScalar(3), toneMapped: false })
          : new THREE.MeshStandardMaterial({ color: f[0], metalness: f[1] ?? 0, roughness: f[2] ?? 0.85 });
      }
      (m as THREE.MeshStandardMaterial).vertexColors = true;
      m.needsUpdate = true;
    }
    // Signs, leaves, stencils and boards are scenery too: they take the walls' least light, not the people's.
    if (m instanceof THREE.MeshStandardMaterial) (m.defines ??= {}).OP_WORLD = '';
    this.materials.set(name, m);
    return m;
  };

  async build(onProgress?: (fraction: number, label: string) => void, onMapReady?: () => Promise<void>): Promise<void> {
    const { ctx } = this;
    const t0 = performance.now();
    let lastYield = t0;
    /** Lets the browser paint progress, without paying a macrotask for every small step. */
    const report = async (f: number, label: string) => {
      onProgress?.(f, label);
      const now = performance.now();
      if (now - lastYield > 60) {
        await new Promise(r => setTimeout(r, 0));
        lastYield = performance.now();
      }
    };

    resetSignAtlas();
    resetNeonAtlas();
    resetStencilAtlas();
    const kit = new Kit(ctx.physics);
    const spec = this.spec;
    await report(0.01, 'Pouring concrete');
    if (!this._def) {
      this._def = await selectMap();
      this.bounds.copy(this._def.bounds);
    }
    const def = this._def;
    // Fetch only this map's reflections, overlapping geometry and material generation.
    const environment = ctx.render.prepareEnvironment?.(def.atmosphere ?? 'night');
    for (let i = 0; i < def.stages.length; i++) {
      const stage = def.stages[i]!;
      await report(0.02 + (i / def.stages.length) * 0.25, stage.label);
      const s0 = performance.now();
      stage.run(kit, spec);
      this.report[`stage:${stage.label}`] = Math.round(performance.now() - s0);
    }
    this.report.authorMs = Math.round(performance.now() - t0);
    def.author(kit, spec);
    if (def.wind) spec.wind = def.wind;

    // Interactive objects add colliders and static trim, so they go before the AO bake and the nav sample.
    this.objects = new Objects(ctx, spec, kit, this.material);
    ctx.physics.step(1 / 60);

    const t1 = performance.now();
    // Include the debris pools: a first-use bake there would block behind the scene shader queue.
    const surfaces = new Set<Mat>([...this.objects.walls.debris.mats, ...this.objects.props.debris.mats]);
    for (const geo of [kit.geo, spec.fragile, spec.furniture.geo]) {
      if (geo) for (const b of geo.buckets.values()) if (b.ni > 0) surfaces.add(b.mat);
    }
    await Promise.all([
      environment,
      ctx.render.materials?.prepareWorld?.(surfaces),
      kit.vox.bake(kit.geo, f => report(0.27 + f * 0.13, 'Weathering steel')),
    ]);
    if (spec.furniture.parts.length) await kit.vox.bake(spec.furniture.geo, () => report(0.4, 'Weathering steel'));
    this.report.bakeMs = Math.round(performance.now() - t1);

    const frame = spec.frame;
    const skin = frame ? new StructuralSkin(frame.members, this.material, frame.units, kit.geo.owners) : undefined;
    if (skin) for (const f of frame!.fittings) skin.fit(f.collider, f.half, f.unit);
    const group = kit.geo.finish(this.material, skin);
    if (this._def?.look) for (const o of [...group.children]) {
      if (o.name.startsWith('foliage:')) group.add(foliageShadow(o as THREE.Mesh));
    }
    if (spec.fragile) {
      this.fragile = spec.fragile.finish(this.material);
      this.fragile.name = 'fragile-dressing';
      group.add(this.fragile);
      spec.fragile.clear();
    }
    this.group = group;
    if (ctx.render.scene instanceof THREE.Scene) ctx.render.scene.add(group, this.objects.root);
    this.report.triangles = kit.geo.triangles() + spec.furniture.geo.triangles();
    this.report.vertices = kit.geo.vertices() + spec.furniture.geo.vertices();
    this.objects.props.parts.finish();
    this.report.meshes = group.children.length;
    this.report.colliders = kit.colliders;
    this.report.lights = kit.lights.length;
    // Drop raw CPU vertex/index builder arrays now that BufferGeometries are built.
    kit.geo.clear();

    // Apply map atmosphere (e.g. golden dawn desert, overcast war front, or clear daytime Office) before baking sky irradiance into the LightVolume.
    if (def.atmosphere) {
      (ctx.render as { setAtmosphere?: (a: Atmosphere, sun?: readonly [number, number, number], gain?: number) => void }).setAtmosphere?.(def.atmosphere, def.sun, def.sunGain);
    }
    if (def.fogDensity !== undefined) {
      const fog = (ctx.render as unknown as { fog?: { density: number } }).fog;
      if (fog) fog.density = def.fogDensity;
    }
    ctx.render.setLook?.(def.look);

    // The light bake runs in a worker, so start it first and let nav use the main thread in the meantime.
    const t3 = performance.now();
    const bake = ctx.render.bakeLightVolume?.({
      bounds: def.lightBounds,
      lights: kit.lights,
      isSolid: (x, y, z) => kit.vox.isSolid(x, y, z),
      voxelGrid: kit.vox.grid(),
      voxelSize: def.lightCell,
      ambientFloor: def.ambientFloor,
      surfaceFloor: def.look?.surfaceFloor,
    });

    const navBounds = def.navBounds ?? this.bounds;
    const releaseNavProxies = registerDestructionNavProxies(ctx.physics, spec.destructionClusters);
    let stats: NavBuildStats;
    let bare: number[] = [];
    try {
      stats = await this.navGraph.build(navBounds, spec.jumpLinks, def.navHub, f => report(0.42 + f * 0.4, 'Walking the floors'), def.nav);
    } finally {
      releaseNavProxies();
    }
    if (skin) bare = NavKeeper.colliders(ctx.physics);
    this.report.navNodes = stats.nodes;
    this.report.navLinks = stats.links;
    this.report.navRemoved = stats.removed;
    this.report.navMs = Math.round(stats.ms);
    this.report.navMemoryBytes = this.navGraph.memoryBytes();
    this.report.navCell = this.navGraph.cell;
    this.objects.walls.attach(this.navGraph);
    this.objects.props.attach(this.navGraph);
    this.objects.tables?.attach(this.navGraph);
    this.objects.cars.attach(this.navGraph);
    this.objects.cradles.attach(this.navGraph);
    this.objects.destruction.attachNav(this.navGraph);
    this.objects.fire.attachNav(this.navGraph);
    for (const c of spec.destructionClusters) this.objects.destruction.addCluster(c);
    if (skin) this.objects.destruction.addCluster({ ...frame!.cluster, nodes: skin.members.map(m => m.spec), skin });
    this.objects.bindCarriers();
    this.objects.destruction.flushBatches();
    this.objects.walls.debris.warm();
    this.objects.props.debris.warm();

    this.zones = spec.zones;
    this.playerSpawns = spec.playerSpawns;
    this.pickupSpots = spec.pickupSpots;
    const t2 = performance.now();
    this.spawnPoints = buildSpawns(ctx.physics, this.navGraph, spec, p => this.zoneAt(p));
    this.report.spawnMs = Math.round(performance.now() - t2);
    this.report.spawns = this.spawnPoints.length;
    if (skin) {
      const { destruction } = this.objects, id = frame!.cluster.id!, original = new Set(bare);
      const furniture = new Set(spec.furniture.items.flatMap(i => i.colliders.map(c => c.handle)));
      destruction.ground = new Set(bare.filter(h => !skin!.fitted.has(h) && !furniture.has(h)));
      this.keeper = new NavKeeper(ctx.physics, this.navGraph, { bounds: navBounds, links: spec.jumpLinks, hub: def.navHub, options: def.nav }, original,
        () => destruction.getCluster(id)!.frame!, whole => this.relocate(whole));
      this.spots = [...this.spawnPoints.filter(s => s.kind !== 'air').map(s => s.position), ...this.playerSpawns.map(s => s.position), ...this.pickupSpots]
        .map(at => ({ at, from: at.clone() }));
    }

    // Hinged doors are traversable routes. Only add their moving collision after sampling walkable space.
    if (def.id === 'office') {
      const [doors, water] = await Promise.all([import('./map/office/doors'), import('./map/office/fountain')]);
      this.objects.doors = new doors.OfficeDoors(ctx, this.objects.walls.debris);
      this.objects.water = new water.Fountain(ctx);
      this.objects.wet.pool(water.POOL.x, 0, water.POOL.z, water.POOL.radius, water.POOL.water);
      const tape = await import('./map/office/tape'), { objects } = this;
      objects.tape = new tape.CautionTape(ctx, spec.tapes, () => passers(ctx, objects.doors!));
      objects.root.add(objects.doors!.mesh, objects.water!.root, objects.tape.mesh);
      const { doors: hung, destruction } = this.objects;
      const office = destruction.getCluster('office')!;
      hung.hang(p => office.nodes.reduce((d, n) => Math.min(d, destruction.distanceTo(n, p)), Infinity));
      destruction.onRelease((_, node) => hung.unhang(p => destruction.distanceTo(node, p)));
    }
    await report(0.85, 'Charting');
    this.minimap = drawMinimap(this.navGraph, spec, kit, def.minimapExtent);
    this.report.buildMs = Math.round(performance.now() - t0);

    await report(0.87, def.readyLabel);
    // The map and navigation are ready. Let mission setup share the light worker's remaining time.
    await Promise.all([bake, onMapReady?.()]);
    const renderExt = ctx.render as {
      compileScene?: () => Promise<void>;
      refreshStaticShadows?: () => void;
    };
    if (renderExt.compileScene) {
      await renderExt.compileScene().catch(() => {});
    }
    renderExt.refreshStaticShadows?.();
    this.report.lightBakeMs = Math.round(performance.now() - t3);
    this.report.totalMs = Math.round(performance.now() - t0);
    await report(1, 'Ready');
  }

  zoneAt(p: THREE.Vector3): MapZone | null {
    const zones = this.zones;
    const override = this.def.zoneOverride?.(p, zones);
    if (override) return override;
    for (let i = 0; i < zones.length; i++) if (zones[i]!.bounds.containsPoint(p)) return zones[i]!;
    return null;
  }

  /** Goes up whenever a floor has gone from under whatever stood on it. */
  get lostFloors(): number { return this.objects.destruction.lostFloors; }

  /** Every spawn and pickup spot stays where the map put it while the ground there is as it was, and moves to the nearest there is when not. */
  private relocate(whole: boolean): void {
    const p = new THREE.Vector3();
    for (const { at, from } of this.spots) {
      at.copy(from);
      if (whole || (this.navGraph.nearest(from, 1.6, p) && Math.abs(p.y - from.y) < 0.3)) continue;
      if (!this.clearSpot(from, p)) p.copy(this.def.navHub);
      at.set(p.x, p.y + 0.1, p.z);
    }
  }

  /** True when a body with its feet there would be inside something of the map's. */
  blocked(feet: THREE.Vector3, radius = 0.35, height = 1.7, own?: readonly RAPIER.Collider[]): boolean {
    const { R, world } = this.ctx.physics;
    // Off the floor it stands on, or that would count.
    const lift = 0.15, half = Math.max(0.01, (height - lift) / 2 - radius);
    return world.intersectionWithShape(
      { x: feet.x, y: feet.y + lift + half + radius, z: feet.z }, { x: 0, y: 0, z: 0, w: 1 }, new R.Capsule(half, radius), undefined, groups(0xffff, CG.World),
      undefined, undefined, own && (c => !own.includes(c)),
    ) !== null;
  }

  /** The nearest walkable place with room for a body: a desk or a leaning slab leaves no mark on ground that is new. */
  clearSpot(from: THREE.Vector3, out: THREE.Vector3, radius = 0.35, height = 1.7): boolean {
    const near = new THREE.Vector3();
    for (let i = 0; i < 260; i++) {
      const r = Math.ceil(i / 8) * 1.5, a = i * Math.PI / 4;
      if (this.navGraph.nearest(near.set(from.x + Math.cos(a) * r, from.y, from.z + Math.sin(a) * r), 24, out) && !this.blocked(out, radius, height)) return true;
    }
    return false;
  }

  update(): void {
    this.objects.update();
    this.keeper?.update(this.ctx.time.dt);
    // Every enemy chases the player, so the flow field follows them without anyone having to ask.
    const p = this.ctx.player?.position;
    if (p instanceof THREE.Vector3) this.navGraph.setTarget(p);
    this.navGraph.update();
  }

  reset(): void {
    this.objects.reset();
    this.keeper?.reset();
    if (this.fragile) this.fragile.visible = true;
  }

  /** There is something here that comes down and can be put back. */
  get restorable(): boolean { return this.objects.destruction.size > 0; }

  /** `reset()` under a run that goes on. */
  restore(): void { restoreMap(this.ctx, this); }
}

const _passers: { position: THREE.Vector3; speed: THREE.Vector3 | null }[] = [];
/** Whoever may walk through a strand of tape: you, your friends and every enemy. */
function passers(ctx: Ctx, doors: { link: { remotes: ReadonlyMap<string, { char: { root: THREE.Object3D } }> } | null }): typeof _passers {
  let n = 0;
  const add = (position: THREE.Vector3, speed: THREE.Vector3 | null) => { const o = (_passers[n++] ??= { position, speed }); o.position = position; o.speed = speed; };
  if (ctx.player?.alive && ctx.player.position instanceof THREE.Vector3) add(ctx.player.position, ctx.player.velocity ?? null);
  for (const r of doors.link?.remotes.values() ?? []) if (r.char.root.visible) add(r.char.root.position, null);
  const alive = ctx.enemies?.alive;
  for (let i = 0; alive && i < alive.length; i++) add(alive[i]!.position, null);
  _passers.length = n;
  return _passers;
}
