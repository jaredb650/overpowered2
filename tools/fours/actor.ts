import * as T from 'three';
import { HumanoidBone as H } from '../../src/characters/rig';
import { poseActor } from '../../src/enemies/outpost/executions/fours/actor';
export { falls, type Take } from '../../src/enemies/outpost/executions/fours/actor';
import { parseModel } from '../../src/characters/model';
import { createCharacterMaterial, createDetailTexture } from '../../src/characters/material';
import type { Ctx } from '../../src/core/contracts';

const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);

export async function actor(scene: T.Scene) {
  const detail = createDetailTexture();
  const load = async (id: string) => {
    const dir = 'assets/characters/';
    const model = parseModel(await (await fetch(dir+id+'.bin')).arrayBuffer());
    const { albedo, normal } = model.meta.atlas!;
    const texture = async (name: string, srgb = false) => {
      const bitmap = await createImageBitmap(await (await fetch(dir+name)).blob(),
        {premultiplyAlpha:'none',colorSpaceConversion:'none'});
      const tex = new T.Texture(bitmap);
      tex.flipY = false;
      tex.anisotropy = 8;
      tex.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
      tex.needsUpdate = true;
      return tex;
    };
    const [atlasA,atlasB] = await Promise.all([texture(albedo,true),texture(normal)]);
    const material = createCharacterMaterial({render:{}} as Ctx,{detail,atlasA,atlasB,extraBase:0});
    return { geometry:model.lods[0], material, meta:model.meta };
  };
  const [body,helmet] = await Promise.all([load('trooper'),load('trooperHelmet')]);
  // The bake has a detached rectangle behind the belt. Filter that island
  // on the review mesh only, keeping the pack and its aerial on the chest.
  const indices = body.geometry.index!;
  const pos = body.geometry.attributes.position;
  const belt = (i: number) => pos.getZ(i) < -.24 && pos.getY(i) < 1.1;
  const kept: number[] = [];
  for(let i=0;i<indices.count;i+=3){
    const a=indices.getX(i), b=indices.getX(i+1), c=indices.getX(i+2);
    if(!belt(a) && !belt(b) && !belt(c)) kept.push(a,b,c);
  }
  body.geometry.setIndex(kept);
  const mesh = new T.SkinnedMesh(body.geometry,body.material);
  const bones = body.meta.skeleton.map(({pos,name}) => {
    const bone = new T.Bone();
    bone.name = name;
    bone.position.fromArray(pos);
    return bone;
  });
  body.meta.skeleton.forEach(({parent},i) => {
    if (parent >= 0) {
      bones[i].position.sub(v().fromArray(body.meta.skeleton[parent].pos));
      bones[parent].add(bones[i]);
    } else mesh.add(bones[i]);
  });
  mesh.bind(new T.Skeleton(bones));
  const hat = new T.Mesh(helmet.geometry,helmet.material);
  bones[H.head].add(hat);
  mesh.frustumCulled = false;
  mesh.castShadow = hat.castShadow = mesh.receiveShadow = hat.receiveShadow = true;
  scene.add(mesh);
  return {pose:poseActor(bones),bones,mesh,hat};
}
