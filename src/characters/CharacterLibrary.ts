/** Loads baked models and pools skinned instances per archetype, all sharing geometry. */
import * as THREE from 'three';
import type { CapsuleHit, CharacterInstance, CharacterLibrary, Ctx } from '../core/contracts';
import { CAST, archetypeById, rigFor, type ArchetypeDef } from './archetypes';
import { Character, charKit, FAR_LOD, propLodsMap, SeveredPart, type ArchetypeData } from './Character';
import { HumanoidBone as HB } from './rig';
import type { WeaponGrip } from './animation/HumanoidAnimator';
import { buildInterior, measureBody } from './anatomy/build';
import { buildInterior as buildInteriorLegacy } from './anatomy/legacy/build';
import { createInteriorMaterial as createInteriorMaterialLegacy } from './anatomy/legacy/interior';
import { BloodSurfacePool, buildWalkMesh } from './anatomy/bloodSurface';
import { createInteriorMaterial } from './anatomy/interior';
import { createBackingMaterial } from './anatomy/backing';
import { createFleshMaterial } from './anatomy/flesh/look';
import { Gore13 } from '../core/gore13';
import { WoundKind } from './anatomy/wounds';
import { createCharacterMaterial, characterDetail, type SurfaceOptions } from './material';
import { parseModel, type LoadedModel } from './model';
import type { HumanoidAnimator } from './animation/index';
import type { Manifest, Socket } from './format';
import { ACTIVE } from '../contracts/select';
import { fetchAsset } from '../core/fetchAsset';
import { BUILD } from '../net/build';
import { DevFlags } from '../core/devflags';
import { enqueueIdle } from '../core/idleBudget';
import { organVolumes } from './anatomy/organVolume';
import { stepHeight } from './animation/recoveryStep';
import { Gore8 } from '../core/gore8';
import { Gore6 } from '../core/gore6';
import { HumanoidBone } from './rig';
import { forgetPose, prepareSkinRay, raySkin } from '../gore/surface';
import { insideBodies } from './insideCap';
import { ELITE_EXTRA_MODELS, isEliteId } from './elite/ids';
import { ELITE_SURFACE, fitElite, refitElite } from './elite/kit';
import { isBladeId } from './blade/ids';
import { fitBlade, refitBlade } from './blade/kit';

const BASE = 'assets/characters/';
const VERSION_QS = BUILD && BUILD !== 'dev' ? `?v=${encodeURIComponent(BUILD)}` : '';
/**
 * Foreclosure fights Holdfast's militia, and nothing else does (docs/notes/characters.md, The militia): on its page these
 * load their bake in `militia/` instead, and the Riot carries `militiaShield` (the Bailiffs' `riotShield` stays dark).
 */
const MILITIA: ReadonlySet<string> = new Set(ACTIVE.def.id !== 'foreclosure' ? [] : [
  'trooper', 'gunner', 'brute', 'rocketeer', 'sniper', 'riot', 'warden', 'trooperHelmet', 'gunnerHelmet', 'rocketeerHelmet', 'riotHelmet',
  'trooperHeadPartialSide', 'trooperHeadPartialTop', 'gunnerHeadPartialSide', 'gunnerHeadPartialTop', 'bruteHeadPartialSide', 'bruteHeadPartialTop',
  'minigun', 'sniperRifle', 'militiaShield',
]);
/** What the militia carries instead: its own shield, and its priest's staff for the Warden's projector. */
const MILITIA_KIT: Readonly<Record<string, string>> = { riotShield: 'militiaShield', wardProjector: 'wardenStaff' };
const kitOf = (def: ArchetypeDef) => (MILITIA.has(def.id) ? def.props.map(p => ({ ...p, model: MILITIA_KIT[p.model] ?? p.model })) : def.props);
const stanceOf = (def: ArchetypeDef): ArchetypeDef['stance'] => (MILITIA.has(def.id) && def.id === 'warden' ? 'staff' : def.stance);
/** Enough for the 48 live enemies with room for corpses held by gore. */
const MAX_INSTANCES_PER_ARCHETYPE = 96;
const MAX_LIMBS_PER_ARCHETYPE = 24;
/** Far enough under the world that nothing can see it. */
const WARM_DEPTH = -2000;

interface Loaded {
  atlasA?: THREE.Texture | null;
  model: LoadedModel;
  material: THREE.Material;
  woundMaterial: THREE.Material;
  woundDiscardMaterial: THREE.Material;
  farMaterial: THREE.Material;
  farWoundMaterial?: THREE.Material;
  surface: SurfaceOptions;
  /** The same surface without the engine's lighting, made on request. */
  plain: THREE.Material | null;
}

interface Entry extends ArchetypeData {
  fleshy: boolean;
  free: Character[];
  active: Set<Character>;
  freeLimbs: SeveredPart[];
  activeLimbs: SeveredPart[];
  warmedAnatomy: boolean;
  warmAnatomy(): void;
  warmAnatomyStep(): boolean;
  disposeAnatomy(): void;
}

async function loadTexture(url: string, srgb: boolean): Promise<THREE.Texture> {
  // Metalness and emissive live in alpha, so the browser must not premultiply it into the colour.
  const bitmap = await createImageBitmap(await fetchAsset(url, r => r.blob()), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const tex = new THREE.Texture(bitmap);
  tex.flipY = false;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** What `CharacterLibrary.outfit` puts on a body: a gun, perhaps headgear, pieces on bones, a wall that rides with the gun. */
export interface Outfit {
  gun: string;
  head: string | null;
  worn: readonly { readonly model: string; readonly bone: number }[];
  onGun?: string;
  stance: ArchetypeDef['stance'];
}

export class CharacterLibraryImpl implements CharacterLibrary {
  readonly bloodPool = new BloodSurfacePool();
  private readonly players = new WeakSet<Character>();
  private readonly entries = new Map<string, Entry>();
  private readonly loading = new Map<string, Promise<void>>();
  private readonly models = new Map<string, Promise<Loaded>>();
  private detail: THREE.Texture | null = null;
  private manifest: Promise<Manifest> | null = null;
  private warmed = false;
  private readonly idleWarmQueue: string[] = [];
  private idleWarmScheduled = false;

  constructor(private readonly ctx: Ctx) {}

  private getManifest(): Promise<Manifest> {
    this.manifest ??= fetchAsset(`${BASE}manifest.json${VERSION_QS}`, r => r.json() as Promise<Manifest>).catch(err => {
      this.manifest = null;
      throw err;
    });
    return this.manifest;
  }

  private async loadModel(id: string): Promise<Loaded> {
    let p = this.models.get(id);
    if (!p) {
      p = (async () => {
        const manifest = await this.getManifest();
        const file = MILITIA.has(id) ? `militia/${id}.bin` : (manifest.models[id]?.file ?? `${id}.bin`);
        if (!file) throw new Error(`Model "${id}" is not baked. Run tools/bake/bake.ts ${id}`);
        const url = (path: string): string => {
          const hash = manifest.hashes?.[path];
          return BASE + path + (hash ? `?v=${hash}` : VERSION_QS);
        };
        const model = parseModel(await fetchAsset(url(file), r => r.arrayBuffer()));
        const glRenderer = this.ctx?.render?.renderer;
        if (!this.detail) {
          this.detail = characterDetail();
          glRenderer?.initTexture(this.detail);
        }
        const atlas = model.meta.atlas;
        const dir = file.slice(0, file.lastIndexOf('/') + 1);
        const [atlasA, atlasB] = atlas
          ? await Promise.all([loadTexture(url(dir + atlas.albedo), true), loadTexture(url(dir + atlas.normal), false)])
          : [null, null];
        if (atlasA) glRenderer?.initTexture(atlasA);
        if (atlasB) glRenderer?.initTexture(atlasB);
        const character = model.meta.kind === 'character';
        const surface: SurfaceOptions = {
          detail: this.detail, atlasA, atlasB,
          bloodMap: character ? this.bloodPool.texture : null,
          extraBase: model.meta.skeleton.length * 4,
          ...(id.startsWith('elite') ? ELITE_SURFACE : null),
        };
        const material = createCharacterMaterial(this.ctx, surface);
        const farMaterial = character ? createCharacterMaterial(this.ctx, { ...surface, far: true }) : material;
        const woundMaterial = character ? createCharacterMaterial(this.ctx, { ...surface, wounds: true }) : material;
        const woundDiscardMaterial = character ? createCharacterMaterial(this.ctx, { ...surface, wounds: true, woundDiscard: true }) : material;
        const farWoundMaterial = character && DevFlags.preciseHits ? createCharacterMaterial(this.ctx, { ...surface, far: true, wounds: true }) : undefined;
        return { atlasA, model, material, woundMaterial, woundDiscardMaterial, farMaterial, farWoundMaterial, surface, plain: null };
      })().catch(err => {
        this.models.delete(id);
        throw err;
      });
      this.models.set(id, p);
    }
    return p;
  }

  prefetch(archetypes?: string[]): void {
    const ids = archetypes ?? CAST.map(a => a.id);
    for (const id of ids) {
      const def = archetypeById(id);
      this.loadModel(id).catch(() => {});
      const extras = isEliteId(id) ? ELITE_EXTRA_MODELS[id] ?? [] : [];
      for (const propModel of [...kitOf(def).map(p => p.model), ...extras]) {
        this.loadModel(propModel).catch(() => {});
      }
    }
  }

  async load(archetypes?: string[], purpose: 'play' | 'display' = 'play'): Promise<void> {
    const ids = archetypes ?? CAST.map(a => a.id);
    await Promise.all(ids.map(async id => {
      let p = this.loading.get(id);
      if (!p) {
        p = this.loadOne(id).catch(err => {
          this.loading.delete(id);
          throw err;
        });
        this.loading.set(id, p);
      }
      await p;
      // A display request may share its cached model with a later playable scene.
      if (purpose === 'play') this.prepareForPlay(id);
    }));
    if (purpose === 'play') this.warmWounds();
  }

  /**
   * Compiles the wound programs before anyone is shot. Left to first use, the stall lands on the first hit of the game.
   * It needs a real draw, because a program depends on the target and the lights of the pass it runs in, so a wounded
   * body is put out of sight for the first frame the renderer draws.
   */
  private warmWounds(): void {
    if (this.warmed) return;
    // A bare film extra can finish loading first. Wait for a soldier so the
    // batched helmet and equipment programs are included in the same pass.
    const cast = this.ctx.campaign?.warmup?.characters;
    const entry = [...this.entries.values()].find(e => e.fleshy && kitOf(e.def).length > 0 && (!cast || cast.has(e.id)))
      ?? (cast ? undefined : [...this.entries.values()].find(e => e.fleshy));
    const scene = this.ctx.render.scene as THREE.Scene | undefined;
    if (!entry || !scene?.isScene) return;
    this.warmed = true;
    // Open wound (OP2_WOUNDS + OP2_WOUND_DISCARD + interior + backing).
    const body = this.spawn(entry.id) as Character;
    const hit = { kind: WoundKind.crater, bone: 0, point: new THREE.Vector3(0, 1, 0.1), dir: new THREE.Vector3(0, 0, -1), radius: 0.05, depth: 0.05, ragged: 1 };
    const skin = Gore6.opening && DevFlags.warmContacts && DevFlags.preciseHits && this.ctx.game?.state === 'boot'
      ? this.warmSurface(body, hit.dir) : null;
    body.wound(skin ? { ...hit, bone: skin.bone, point: skin.point, surface: skin.surface } : hit);
    // Retire the sample before it can compete for a live body's motion slot.
    if (skin) body.stepTissue(false);
    body.root.position.y = WARM_DEPTH;
    body.root.traverse(o => { o.frustumCulled = false; });
    const group = new THREE.Group();
    group.add(body.root);
    // Non-discard wound shader (OP2_WOUNDS without discard) plus charredVariant on its attached kit.
    const graze = this.spawn(entry.id) as Character;
    graze.wound({ ...hit, kind: WoundKind.graze });
    graze.setBurn(1);
    // A body nobody has shot, and one seen from far off, are two more programs (the plain and the far material): left to
    // first use they link as the first wave walks in. They stand beside the wounded ones for that frame.
    const plain = this.spawn(entry.id) as Character;
    const far = this.spawn(entry.id) as Character;
    far.setLod(FAR_LOD, true);
    const extras: Character[] = [graze, plain, far];
    if (DevFlags.preciseHits) {
      const woundedFar = this.spawn(entry.id) as Character;
      woundedFar.setLod(FAR_LOD, true);
      woundedFar.wound(hit);
      extras.push(woundedFar);
    }
    const machineEntry = [...this.entries.values()].find(e => !e.fleshy);
    if (machineEntry) {
      const machine = this.spawn(machineEntry.id) as Character;
      extras.push(machine);
    }
    for (const extra of extras) {
      extra.root.position.y = WARM_DEPTH;
      extra.root.traverse(o => { o.frustumCulled = false; });
      group.add(extra.root);
    }
    scene.add(group);
    // Near a soldier, even displaying the interaction prompt requests a separate
    // unlit pass. Compile all the skin and kit variants together before play.
    // Outside scripted missions, defer allocating the depth targets until a prompt appears.
    this.ctx.render.warmViewOccluder?.(group, !cast);
    body.inside!.onAfterRender = () => {
      body.inside!.onAfterRender = () => {};
      queueMicrotask(() => {
        group.removeFromParent();
        for (const warm of [body, ...extras]) {
          warm.root.traverse(o => { o.frustumCulled = true; });
          warm.release();
        }
      });
    };
  }

  /** Fit the existing shader sample to the skin so the first visible mark can reuse
   * the triangle search and tissue code. Retain no posed vertices on this spare. */
  private warmSurface(body: Character, dir: THREE.Vector3): CapsuleHit | null {
    body.root.updateMatrixWorld(true);
    const origin = new THREE.Vector3().setFromMatrixPosition(body.bones[HumanoidBone.chest]!.matrixWorld);
    origin.z += body.rig.height;
    const skin: CapsuleHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), bone: -1, region: 'chest', distance: 0 };
    const found = raySkin(body.mesh, body.rig, null, origin, dir, body.rig.height * 2, skin);
    forgetPose(body.mesh);
    return found ? skin : null;
  }

  private scheduleIdleWarm(id: string): void {
    this.idleWarmQueue.push(id);
    if (this.idleWarmScheduled) return;
    this.idleWarmScheduled = true;
    const step = () => {
      while (this.idleWarmQueue.length > 0) {
        const nextId = this.idleWarmQueue[0]!;
        const entry = this.entries.get(nextId);
        if (!entry || entry.warmedAnatomy) {
          this.idleWarmQueue.shift();
          continue;
        }
        // Run one small anatomy stage per idle slice so no single callback spikes a frame.
        if (entry.warmAnatomyStep()) this.idleWarmQueue.shift();
        break;
      }
      if (this.idleWarmQueue.length > 0) enqueueIdle(step);
      else this.idleWarmScheduled = false;
    };
    enqueueIdle(step);
  }

  private async loadOne(id: string): Promise<void> {
    const def = archetypeById(id);
    const { atlasA, model, material, woundMaterial, woundDiscardMaterial, farMaterial, farWoundMaterial } = await this.loadModel(id);
    // An Elite's kit also has models its archetype does not mount: the minigun's barrels, the shield's wing.
    const extras = isEliteId(id) ? ELITE_EXTRA_MODELS[id] ?? [] : [];
    await Promise.all([...kitOf(def).map(p => p.model), ...extras].map(async model => {
      this.propCache.set(model, await this.loadModel(model));
    }));
    const bindPositions = model.meta.skeleton.map(b => new THREE.Vector3(...b.pos));
    const bindInverses = bindPositions.map(p => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
    const n = model.meta.skeleton.length;
    const children: number[][] = Array.from({ length: n }, () => []);
    model.meta.skeleton.forEach((b, i) => {
      if (b.parent >= 0 && i < model.meta.rigBoneCount) children[b.parent]!.push(i);
    });
    const rig = rigFor(def);
    // Flesh on a person's skeleton. Anything else takes dents, not holes.
    const fleshy = def.rig === 'humanoid' && def.stumps === 'flesh';
    // What is under the skin (gore overhaul 2, stage 1), at two levels of detail; `?underskin=0` builds the old one.
    const under = fleshy && DevFlags.underSkin;
    const seed = id.length * 977 + n;
    const interiorMaterial = under ? createInteriorMaterial(this.ctx, this.detail!, n * 4) : fleshy ? createInteriorMaterialLegacy(this.ctx, this.detail!, n * 4) : null;
    const backingMaterial = fleshy ? createBackingMaterial(n * 4, this.detail!) : null;

    const fleshMaterial = under && Gore13.solid ? createFleshMaterial(this.ctx, this.detail!, n * 4, true, atlasA) : null;
    const flapMaterial = fleshMaterial && Gore13.flaps ? createFleshMaterial(this.ctx, this.detail!, 0, false, atlasA) : null;

    // Models outside the boot cast (such as lab-only characters) can still build anatomy on demand.
    let measureBuilt = false;
    let measureCache: ReturnType<typeof measureBody> | null = null;
    const getMeasure = () => {
      if (!measureBuilt) {
        measureBuilt = true;
        measureCache = under ? measureBody(model, rig, bindPositions) : null;
      }
      return measureCache;
    };
    // Fit the two opening-wave organ meshes during existing boot work.
    // Other models, including sandbox-only assets, stay on demand.
    const firstWave = DevFlags.warmContacts && this.ctx.game?.state === 'boot' && (id === 'husk' || id === 'trooper');
    const fitOrgans = firstWave && under && Gore8.organs && DevFlags.preciseHits;
    let interiorBuilt = false;
    let interiorCache: THREE.BufferGeometry | null = null;
    const getInterior = () => {
      if (!interiorBuilt) {
        interiorBuilt = true;
        interiorCache = under
          ? buildInterior(model, rig, bindPositions, seed, 1, getMeasure()!)
          : fleshy ? buildInteriorLegacy(model, rig, bindPositions, seed) : null;
        if (fitOrgans && interiorCache) organVolumes(interiorCache);
      }
      return interiorCache;
    };
    let interiorFarBuilt = false;
    let interiorFarCache: THREE.BufferGeometry | null = null;
    const getInteriorFar = () => {
      if (!interiorFarBuilt) {
        interiorFarBuilt = true;
        interiorFarCache = under ? buildInterior(model, rig, bindPositions, seed, 0.5, getMeasure()!) : null;
        if (fitOrgans && interiorFarCache) organVolumes(interiorFarCache);
      }
      return interiorFarCache;
    };
    let walkMeshBuilt = false;
    let walkMeshCache: ReturnType<typeof buildWalkMesh> = null;
    const getWalkMesh = () => {
      if (!walkMeshBuilt) {
        walkMeshBuilt = true;
        walkMeshCache = fleshy ? buildWalkMesh(model) : null;
      }
      return walkMeshCache;
    };
    let skinRayDone = false;
    let warmStage = 0;

    const entry: Entry = {
      id, def, rig, model, material, woundMaterial, woundDiscardMaterial, farMaterial, farWoundMaterial,
      fleshy,
      get interior() { return getInterior(); },
      get interiorFar() { return getInteriorFar(); },
      get flesh() { return getMeasure()?.flesh ?? null; },
      get volumes() { return getMeasure()?.volumes; },
      get walkMesh() { return getWalkMesh(); },
      bloodPool: this.bloodPool, interiorMaterial, backingMaterial, fleshMaterial, flapMaterial, time: this.ctx.time, boneCount: n, bindInverses, bindPositions, children,
      free: [], active: new Set(), freeLimbs: [], activeLimbs: [],
      warmedAnatomy: false,
      warmAnatomy() {
        if (this.warmedAnatomy) return;
        this.warmedAnatomy = true;
        warmStage = 4;
        if (!skinRayDone && DevFlags.preciseHits && model.meta.kind === 'character') {
          skinRayDone = true;
          for (let i = 0; i < model.lods.length; i++) prepareSkinRay(model.lods[i]!, model.lodsWithCaps[i]);
          for (const g of model.lodsWithCaps) prepareSkinRay(g);
        }
        if (fleshy) {
          getInterior();
          getInteriorFar();
          getWalkMesh();
        }
      },
      warmAnatomyStep(): boolean {
        if (this.warmedAnatomy) return true;
        if (warmStage === 0) {
          warmStage = 1;
          if (!skinRayDone && DevFlags.preciseHits && model.meta.kind === 'character') {
            skinRayDone = true;
            for (let i = 0; i < model.lods.length; i++) prepareSkinRay(model.lods[i]!, model.lodsWithCaps[i]);
            for (const g of model.lodsWithCaps) prepareSkinRay(g);
            if (fleshy) return false;
          }
        }
        if (!fleshy) {
          this.warmedAnatomy = true;
          return true;
        }
        if (warmStage === 1) {
          warmStage = 2;
          getInterior();
          return false;
        }
        if (warmStage === 2) {
          warmStage = 3;
          getInteriorFar();
          return false;
        }
        warmStage = 4;
        getWalkMesh();
        this.warmedAnatomy = true;
        return true;
      },
      disposeAnatomy() {
        if (interiorBuilt) interiorCache?.dispose();
        if (interiorFarBuilt) interiorFarCache?.dispose();
      },
      acquireLimb: () => this.acquireLimb(entry),
    };
    this.entries.set(id, entry);
  }

  private prepareForPlay(id: string): void {
    const entry = this.entries.get(id);
    if (!entry || entry.warmedAnatomy) return;
    // Jobs like fitting an interior can take longer than a whole frame even in an idle callback.
    const plan = this.ctx.campaign?.warmup;
    if (plan || this.ctx.game?.state === 'boot') {
      if (!plan || plan.characters.has(id)) entry.warmAnatomy();
      return;
    }
    if (!this.idleWarmQueue.includes(id)) this.scheduleIdleWarm(id);
  }

  private acquireLimb(e: Entry): SeveredPart {
    let part = e.freeLimbs.pop();
    if (!part) {
      if (e.activeLimbs.length >= MAX_LIMBS_PER_ARCHETYPE) {
        // Oldest-out: the limb most likely to have settled and be out of view.
        e.activeLimbs[0]!.release();
        part = e.freeLimbs.pop()!;
      } else {
        part = new SeveredPart(e);
        part.releaseHook = p => {
          p.live = false;
          const i = e.activeLimbs.indexOf(p);
          if (i >= 0) e.activeLimbs.splice(i, 1);
          e.freeLimbs.push(p);
        };
      }
    }
    part.live = true;
    e.activeLimbs.push(part);
    return part;
  }

  private makeProp(id: string, name: string): THREE.Mesh | null {
    const loaded = this.propCache.get(id);
    if (!loaded) return null;
    const mesh = new THREE.Mesh(loaded.model.lods[0]!, loaded.material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (loaded.model.lods.length > 1) propLodsMap.set(mesh, loaded.model.lods);
    this.ctx.render.registerBatchedProp?.(mesh);
    return mesh;
  }

  private readonly propCache = new Map<string, Loaded>();

  /**
   * A second thing in a hand for a moment (an Advisor's sidearm in a dive): on the hand's socket, hidden, and not one of his
   * props, so nothing drops or chars it. The caller shows it and hides it again. Null until the prop's model is loaded.
   */
  handProp(char: CharacterInstance, model: string, socket: 'handL' | 'handR'): { mesh: THREE.Mesh; rot: THREE.Quaternion; muzzle: THREE.Object3D } | null {
    const c = char as Character;
    const e = this.entries.get(c.archetype);
    const sock = e?.model.meta.sockets[socket];
    const mesh = sock ? this.makeProp(model, model) : null;
    if (!e || !sock || !mesh) return null;
    mesh.position.set(sock.pos[0], sock.pos[1], sock.pos[2]);
    mesh.quaternion.set(sock.rot[0], sock.rot[1], sock.rot[2], sock.rot[3]);
    mesh.scale.setScalar(e.def.proportions.scale);
    const muzzle = new THREE.Object3D();
    const at = this.propCache.get(model)?.model.meta.sockets.muzzle;
    if (at) muzzle.position.set(at.pos[0], at.pos[1], at.pos[2]);
    mesh.add(muzzle);
    mesh.visible = false;
    c.bones[sock.bone]!.add(mesh);
    return { mesh, rot: mesh.quaternion.clone(), muzzle };
  }

  /** A new mesh of a baked prop, for props that live outside a character such as dropped weapons. */
  async prop(id: string): Promise<THREE.Mesh> {
    const loaded = await this.loadModel(id);
    this.propCache.set(id, loaded);
    return this.makeProp(id, id)!;
  }

  spawn(archetype: string, role?: 'player'): CharacterInstance {
    const e = this.entries.get(archetype);
    if (!e) throw new Error(`Archetype "${archetype}" is not loaded. Call load() first.`);
    let c = e.free.pop();
    if (!c) {
      if (e.active.size >= MAX_INSTANCES_PER_ARCHETYPE) {
        // Live teammates and opponents share the Bailiff pool with ragdolls. Recycle only unreserved bodies.
        for (const oldest of e.active) {
          if (this.players.has(oldest)) continue;
          oldest.release();
          break;
        }
        c = e.free.pop();
        if (!c) throw new Error(`All instances of "${archetype}" are reserved for players.`);
      } else {
        c = new Character(e);
        this.fitProps(e, c);
        this.wireGround(e, c);
        if (isEliteId(e.id)) this.fitEliteKit(e, c);
        else if (isBladeId(e.id)) fitBlade(this.ctx, c, e.def, e.model.meta.sockets);
        c.releaseHook = inst => {
          if (!inst.live) return;
          inst.live = false;
          inst.root.removeFromParent();
          inst.reset();
          this.players.delete(inst);
          e.active.delete(inst);
          e.free.push(inst);
        };
      }
    }
    refitElite(c);
    refitBlade(c);
    c.live = true;
    if (role === 'player') this.players.add(c);
    e.active.add(c);
    return c;
  }

  private fitEliteKit(e: Entry, c: Character): void {
    fitElite(this.ctx, c, e.def, {
      shell: e.model.eliteShell,
      make: model => {
        const mesh = this.makeProp(model, model);
        return mesh;
      },
      sockets: model => this.propCache.get(model)?.model.meta.sockets ?? {},
    });
  }

  /** Foot plants sample the real floor, and heavy bodies shake the camera and kick up dust as they land. */
  private wireGround(e: Entry, c: Character): void {
    const { ctx } = this;
    if (typeof ctx.physics?.raycastInto === 'function') c.anim.stepSupport = (x, y, z) => stepHeight(ctx.physics, x, y, z);
    c.anim.groundAt = (x, y, z) => ctx.world.nav?.groundHeight?.(x, y, z) ?? Number.NaN;
    // Every foot plant goes to gore: a foot that has stepped in blood leaves prints.
    c.anim.onFootstep = (x, y, z, strength) => ctx.gore.footfall?.(c, x, y, z, strength);
    if (e.def.weight < 0.7) return;
    const reach = e.rig.height * 6;
    const dust = new THREE.Vector3();
    c.anim.onFootstep = (x, y, z, strength) => {
      ctx.gore.footfall?.(c, x, y, z, strength);
      dust.set(x, y + 0.05, z);
      ctx.fx.smoke?.(dust, 0x8894a4, 0.5 * e.def.proportions.scale, 0.5);
      const p = ctx.player.position;
      const d = p ? Math.hypot(p.x - x, p.z - z) : Number.NaN;
      if (d < reach) ctx.camera.addTrauma?.(e.def.weight * strength * 0.3 * (1 - d / reach));
    };
  }

  /** Mounts the archetype's baked props and tells the animator how they are held. */
  private fitProps(e: Entry, c: Character): void {
    for (const p of kitOf(e.def)) this.mount(e, c, p, stanceOf(e.def), false);
    if (e.def.rig === 'humanoid') this.issued.set(c, { grip: (c.anim as unknown as HumanoidAnimator).held, muzzle: c.muzzle });
  }

  /**
   * Fits baked props to a body for as long as it is out, as if its archetype carried them, and sets how they are held: for one
   * body that carries different kit per wearer (the allies' Bailiffs). Whatever the last `arm` fitted is replaced. Load the props
   * first (`prop(id)`). Humanoids only.
   */
  arm(char: CharacterInstance, kit: readonly { model: string; socket: string }[], stance: ArchetypeDef['stance']): void {
    const c = char as Character;
    const e = this.entries.get(c.archetype);
    if (!e || e.def.rig !== 'humanoid') return;
    const anim = c.anim as unknown as HumanoidAnimator;
    for (let i = c.props.length - 1; i >= 0; i--) {
      const p = c.props[i]!;
      if (!p.object.userData.armed) continue;
      p.object.removeFromParent();
      c.props.splice(i, 1);
    }
    c.muzzle = null;
    anim.setGrip(null);
    anim.setShield(null);
    anim.setStance(stance);
    for (const p of kit) this.mount(e, c, p, stance, true);
  }

  /** Loads props that no archetype carries by itself: an outfit's (`outfit`). */
  async loadProps(models: readonly string[]): Promise<void> {
    await Promise.all(models.map(async m => { this.propCache.set(m, await this.loadModel(m)); }));
  }

  /** Whether every one of these props is loaded: an outfit is put on in one go or not at all. */
  propsReady(models: readonly string[]): boolean {
    for (const m of models) if (!this.propCache.has(m)) return false;
    return true;
  }

  /** What each body carried when it was made, for an outfit to give back. */
  private readonly issued = new WeakMap<Character, { grip: WeaponGrip | null; muzzle: THREE.Object3D | null }>();
  /** The meshes a body has worn, by bone and model: a pooled body dressed the same way again makes nothing new. */
  private readonly wardrobe = new WeakMap<Character, Map<string, THREE.Mesh>>();

  /**
   * Dresses one pooled humanoid as something other than its archetype carries, until it goes back to the pool (characters/variants):
   * its own gun, helmet and pack are hidden, and the reset puts the archetype's grip, muzzle and stance back. `head` or `gun` that
   * the archetype already carries stays the baked one. False, and nothing touched, while a model is not loaded.
   */
  outfit(char: CharacterInstance, o: Outfit): boolean {
    const c = char as Character;
    const e = this.entries.get(c.archetype);
    if (!e || e.def.rig !== 'humanoid') return false;
    const own = (model: string) => e.def.props.some(p => p.model === model);
    const need = [o.gun, o.head, o.onGun, ...o.worn.map(w => w.model)].filter((m): m is string => !!m && !own(m));
    if (!this.propsReady(need)) return false;
    c.undress();
    for (const p of c.props) {
      if (p.bone !== HB.handR && p.bone !== HB.handL && p.bone !== HB.head && p.bone !== HB.chest) continue;
      p.object.visible = p.object.name === o.gun || p.object.name === o.head;
    }
    let closet = this.wardrobe.get(c);
    if (!closet) this.wardrobe.set(c, (closet = new Map()));
    // Dressed a second time in one life (a co-op copy told more about its man): the first outfit comes off.
    for (let i = c.props.length - 1; i >= 0; i--) {
      const p = c.props[i]!;
      if (!p.untilReset || closet.get(`${p.bone}:${p.object.name}`) !== p.object) continue;
      p.object.removeFromParent();
      c.props.splice(i, 1);
    }
    const take = (bone: number, model: string): THREE.Mesh => this.wornMesh(c, e, bone, model);
    const anim = c.anim as unknown as HumanoidAnimator;
    if (!own(o.gun)) this.gunInHand(c, e, o.gun);
    if (o.head && !own(o.head)) c.attachProp(HB.head, take(HB.head, o.head), true);
    for (const w of o.worn) c.attachProp(w.bone, take(w.bone, w.model), true);
    if (o.onGun) {
      // On the hand and not on the gun, so a round meets it as it meets any plate. It sits where the gun does.
      const sock = e.model.meta.sockets.handR;
      if (sock) {
        const wall = take(sock.bone, o.onGun);
        wall.position.set(sock.pos[0], sock.pos[1], sock.pos[2]);
        wall.quaternion.set(sock.rot[0], sock.rot[1], sock.rot[2], sock.rot[3]);
        c.attachProp(sock.bone, wall, true);
      }
    }
    anim.setStance(o.stance);
    this.undone(c, e);
    return true;
  }

  /**
   * Another gun in his hands, and nothing else about him changed: what he had goes away (it is on the floor, or was never his). Until he
   * goes back to the pool, like an outfit. False, and nothing touched, while the model is not loaded.
   */
  takeUp(char: CharacterInstance, gun: string, stance: ArchetypeDef['stance']): boolean {
    const c = char as Character;
    const e = this.entries.get(c.archetype);
    if (!e || e.def.rig !== 'humanoid' || e.def.props.some(p => p.model === gun) || !this.propsReady([gun])) return false;
    for (const p of c.props) if (p.bone === HB.handR || p.bone === HB.handL) p.object.visible = false;
    if (!this.wardrobe.get(c)) this.wardrobe.set(c, new Map());
    this.gunInHand(c, e, gun);
    const anim = c.anim as unknown as HumanoidAnimator;
    anim.setStance(stance);
    // An outfit already knows how to give back what the body was made with.
    if (!c.onUndress) this.undone(c, e);
    return true;
  }

  /** What going back to the pool puts back. */
  private undone(c: Character, e: Entry): void {
    const was = this.issued.get(c);
    const anim = c.anim as unknown as HumanoidAnimator;
    c.onUndress = () => {
      if (was) {
        anim.setGrip(was.grip);
        c.muzzle = was.muzzle;
      }
      anim.setStance(stanceOf(e.def));
    };
  }

  /** One of the meshes this body has worn, or a new one, clean and in place on nothing. */
  private wornMesh(c: Character, e: Entry, bone: number, model: string): THREE.Mesh {
    const closet = this.wardrobe.get(c)!;
    const key = `${bone}:${model}`;
    let mesh = closet.get(key);
    if (!mesh) closet.set(key, (mesh = this.makeProp(model, model)!));
    charKit(mesh, false);
    mesh.visible = true;
    mesh.layers.set(0);
    mesh.position.set(0, 0, 0);
    mesh.quaternion.identity();
    mesh.scale.setScalar(e.def.proportions.scale);
    const lods = propLodsMap.get(mesh);
    if (lods && lods.length > 0) mesh.geometry = lods[0]!;
    return mesh;
  }

  /** A gun that is not his archetype's own, in his right hand, with its muzzle and where his left hand goes. */
  private gunInHand(c: Character, e: Entry, model: string): void {
    const sock = e.model.meta.sockets.handR, meta = this.propCache.get(model)!.model.meta;
    if (!sock) return;
    const gun = this.wornMesh(c, e, sock.bone, model);
    gun.position.set(sock.pos[0], sock.pos[1], sock.pos[2]);
    gun.quaternion.set(sock.rot[0], sock.rot[1], sock.rot[2], sock.rot[3]);
    c.attachProp(sock.bone, gun, true);
    const scale = e.def.proportions.scale, fg = meta.sockets.foregrip, mz = meta.sockets.muzzle;
    let muzzle = gun.userData.muzzle as THREE.Object3D | undefined;
    if (!muzzle && mz) {
      muzzle = new THREE.Object3D();
      muzzle.position.set(mz.pos[0], mz.pos[1], mz.pos[2]);
      gun.add(muzzle);
      gun.userData.muzzle = muzzle;
    }
    c.muzzle = muzzle ?? null;
    (c.anim as unknown as HumanoidAnimator).setGrip({
      socketPos: gun.position.clone(), socketRot: gun.quaternion.clone(),
      foregrip: fg ? new THREE.Vector3(fg.pos[0], fg.pos[1], fg.pos[2]).multiplyScalar(scale) : null,
      stock: Math.max(0, -meta.bounds.min[2]) * scale, reach: meta.bounds.max[2] * scale, prop: gun,
    });
  }

  private mount(e: Entry, c: Character, p: { model: string; socket: string }, stance: ArchetypeDef['stance'], armed: boolean): void {
    const sock = e.model.meta.sockets[p.socket];
    const loaded = this.propCache.get(p.model);
    if (!sock || !loaded) return;
    const mesh = this.makeProp(p.model, p.model)!;
    mesh.position.set(sock.pos[0], sock.pos[1], sock.pos[2]);
    mesh.quaternion.set(sock.rot[0], sock.rot[1], sock.rot[2], sock.rot[3]);
    if (armed) mesh.userData.armed = true;
    c.attachProp(sock.bone, mesh);
    const scale = e.def.proportions.scale;
    const muzzle = loaded.model.meta.sockets.muzzle;
    if (muzzle && !c.muzzle) {
      c.muzzle = new THREE.Object3D();
      c.muzzle.position.set(muzzle.pos[0], muzzle.pos[1], muzzle.pos[2]);
      mesh.add(c.muzzle);
    }
    if (e.def.rig !== 'humanoid') return;
    const anim = c.anim as unknown as HumanoidAnimator;
    if (p.socket === 'handR' && stance !== 'blades') {
      const fg = loaded.model.meta.sockets.foregrip;
      anim.setGrip({
        socketPos: new THREE.Vector3(sock.pos[0], sock.pos[1], sock.pos[2]),
        socketRot: new THREE.Quaternion(sock.rot[0], sock.rot[1], sock.rot[2], sock.rot[3]),
        foregrip: fg ? new THREE.Vector3(fg.pos[0], fg.pos[1], fg.pos[2]).multiplyScalar(scale) : null,
        stock: Math.max(0, -loaded.model.meta.bounds.min[2]) * scale,
        reach: loaded.model.meta.bounds.max[2] * scale,
        prop: mesh,
      });
      mesh.scale.setScalar(scale);
    } else if (p.socket === 'handL' && stance === 'shield') {
      anim.setShield(new THREE.Quaternion(sock.rot[0], sock.rot[1], sock.rot[2], sock.rot[3]));
      mesh.scale.setScalar(scale);
    } else {
      mesh.scale.setScalar(scale);
    }
  }

  /**
   * The archetype's skin without the engine's light volume and moon shadow, for a scene the world renderer does not
   * light: the main menu's background lights itself with ordinary three.js lights. Load the archetype first.
   */
  async plainMaterial(archetype: string): Promise<THREE.Material> {
    const loaded = await this.loadModel(archetype);
    loaded.plain ??= createCharacterMaterial({ render: {} } as Ctx, loaded.surface);
    return loaded.plain;
  }

  /**
   * Frees an archetype nothing is using: geometry, atlases, materials and the pooled instances. For the ones loaded on
   * request, like the menu's contractor. Returns false, and frees nothing, while any instance or limb is still out.
   */
  unload(archetype: string): boolean {
    const e = this.entries.get(archetype);
    const p = this.models.get(archetype);
    if (!e || !p) return false;
    if (e.active.size > 0 || e.activeLimbs.length > 0) return false;
    for (const c of e.free) {
      const i = insideBodies.indexOf(c);
      if (i >= 0) insideBodies.splice(i, 1);
      c.skeleton.dispose();
    }
    for (const l of e.freeLimbs) l.skeleton.dispose();
    e.disposeAnatomy();
    e.interiorMaterial?.dispose();
    e.backingMaterial?.dispose();
    this.entries.delete(archetype);
    this.loading.delete(archetype);
    this.models.delete(archetype);
    void p.then(l => {
      const { model } = l;
      for (const g of [...model.lods, ...model.lodsWithCaps, ...model.chains.values()]) g.dispose();
      for (const m of new Set([l.material, l.woundMaterial, l.woundDiscardMaterial, l.farMaterial, l.farWoundMaterial, l.plain])) m?.dispose();
      l.surface.atlasA?.dispose();
      l.surface.atlasB?.dispose();
    });
    return true;
  }

  rig(archetype: string) {
    return this.entries.get(archetype)?.rig ?? rigFor(archetypeById(archetype));
  }

  archetypes(): string[] {
    return CAST.map(a => a.id);
  }

  loaded(): string[] {
    return [...this.entries.keys()];
  }

  has(archetype: string): boolean {
    return this.entries.has(archetype);
  }

  sockets(archetype: string): Record<string, Socket> {
    return this.entries.get(archetype)?.model.meta.sockets ?? {};
  }
}
