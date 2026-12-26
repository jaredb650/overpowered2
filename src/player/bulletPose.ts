import { DataTexture, FloatType, Group, Matrix4, Mesh, RGBAFormat, Skeleton, SkinnedMesh, BufferGeometry, Sphere, type Object3D } from 'three';
import type { CharacterInstance } from '../core/contracts';

interface Part {
  geometry: BufferGeometry;
  material: Mesh['material'];
  world: Matrix4;
  bind?: Matrix4;
  bounds?: Sphere;
  range?: { start: number; count: number };
  attributes?: BufferGeometry['attributes'];
}

/** A hit can change the skin, tear off props and deform a previously dented
 * helmet in place. Keep the first state of this volley, including older damage.
 * Wait for a confirmed replay before creating Three objects with random UUIDs. */
export class BulletPose {
  readonly original: Object3D;
  private readonly parts: Part[] = [];
  private readonly matrices?: Float32Array;
  private readonly size: number;
  private readonly owned: BufferGeometry[] = [];
  private skeleton?: Skeleton;
  private group?: Group;

  constructor(char: CharacterInstance, readonly engaged: boolean, readonly marks?: number) {
    this.original = char.root;
    char.root.updateMatrixWorld(true);
    const skin = char.mesh?.skeleton;
    this.size = skin?.boneTexture?.image.width ?? 0;
    if (skin && this.size) {
      // Include the surface rows after the bones. Calling the character's
      // update here would also advance its wound animation and upload state.
      const data = this.matrices = skin.boneMatrices!.slice();
      const m = new Matrix4();
      for (let i = 0; i < skin.bones.length; i++)
        m.multiplyMatrices(skin.bones[i].matrixWorld, skin.boneInverses[i]).toArray(data, i * 16);
    } else {
      // Custom rigs without the character texture use a world-space skin.
      const geometry = char.bakePose();
      this.owned.push(geometry);
      this.parts.push({ geometry, material: char.skinMaterial, world: new Matrix4() });
    }
    char.root.traverseVisible(part => {
      if (!(part instanceof Mesh) || 'isInstancedMesh' in part) return;
      const skinned = part instanceof SkinnedMesh;
      if (skinned && (!this.matrices || part.skeleton !== skin)) return;
      const saved: Part = { geometry: part.geometry, material: part.material, world: part.matrixWorld.clone() };
      if (skinned) {
        saved.bind = part.bindMatrix.clone();
        // Three sorts skinned meshes by their sphere even with culling off.
        saved.bounds = part.boundingSphere?.clone() ?? new Sphere();
      }
      if (part.userData.deformed) {
        // A first dent switches away from the shared template. Later dents
        // write directly into the private position, normal, colour and UV arrays.
        saved.range = { ...saved.geometry.drawRange };
        saved.attributes = {};
        for (const [key, attr] of Object.entries(saved.geometry.attributes)) saved.attributes[key] = attr.clone();
      }
      this.parts.push(saved);
    });
  }

  get copy(): Group {
    if (this.group) return this.group;
    const group = this.group = new Group();
    if (this.matrices) {
      const skeleton = this.skeleton = new Skeleton();
      skeleton.boneMatrices = this.matrices;
      skeleton.boneTexture = new DataTexture(this.matrices, this.size, this.size, RGBAFormat, FloatType);
      skeleton.boneTexture.needsUpdate = true;
      skeleton.update = () => {}; // frozen world matrices, independent of the ragdoll
    }
    for (const p of this.parts) {
      let geometry = p.geometry;
      if (p.attributes) {
        geometry = new BufferGeometry();
        geometry.attributes = p.attributes;
        geometry.setIndex(p.geometry.index?.clone() ?? null);
        geometry.groups = p.geometry.groups.slice();
        geometry.drawRange = p.range!;
        this.owned.push(geometry);
      }
      let copy: Mesh;
      if (p.bind) {
        const body = new SkinnedMesh(geometry, p.material);
        body.bind(this.skeleton!, p.bind);
        body.boundingSphere = p.bounds!;
        body.frustumCulled = false;
        copy = body;
      } else copy = new Mesh(geometry, p.material);
      copy.matrixAutoUpdate = false;
      copy.matrix.copy(p.world);
      group.add(copy);
    }
    return group;
  }

  remove(): void { this.group?.removeFromParent(); }

  dispose(): void {
    this.remove();
    this.skeleton?.dispose();
    for (const geometry of this.owned) geometry.dispose();
  }
}
