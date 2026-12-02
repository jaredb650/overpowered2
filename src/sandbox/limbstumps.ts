/**
 * Torn limb stumps on real bodies (gore overhaul 2, stage 2c; src/gore/stumps/limbs.ts, docs/notes/stumps.md).
 *
 *   /?sandbox=limbstumps&arch=trooper&cut=foreArmL&tear=snap&view=joint
 *
 *   arch   an archetype id (default trooper)
 *   cut    bones to take off, by name, comma separated: upperArmL foreArmL handL thighL shinL footL and the R ones
 *   tear   pull | snap | shred | flap (default pull); several, comma separated, go to the cuts in turn
 *   old    1 draws today's baked cap and funnel instead (the "before")
 *   view   joint (close on the first cut, default) | limb (close on the loose limb's end) | three | far (30 m)
 *   lod    0 | 1 | 2 forces a level of detail
 *   burn   0..1 chars the body first
 *   clay   1 shows the model alone on a grey post, with no body
 *   bones  1 shows the long-bone shard kit instead (gore/bonekit.ts)
 *   q      render quality preset
 *
 * window.__limbstumps: show(options), camera(view), measure(arch), measureAll(), tris().
 */
import * as THREE from 'three';
import { createRenderSystem, type Renderer } from '../render';
import { makeCtx, runLoop } from './harness';
import { createCharacterLibrary, ARCHETYPES } from '../characters/index';
import type { Character, SeveredPart } from '../characters/Character';
import type { BakedLight } from '../core/contracts';
import { STUMP_FITS } from '../gore/stumps';
import {
  buildLimbStump, limbFitFor, limbFrame, limbIsRight, limbJointOf, limbStumpTriangles, placeLimbStump, LIMB_JOINTS, LIMB_TEARS,
  type LimbFit, type LimbJoint, type LimbTear,
} from '../gore/stumps/limbs';
import { LIMB_R } from '../gore/stumps/limb';

interface Shown { arch: string; cuts: string[]; tears: LimbTear[]; old: boolean; lod: number; burn: number }

export default async function limbstumps(params: URLSearchParams): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const render = (await createRenderSystem(canvas)) as Renderer;
  const ctx = makeCtx({ render });
  render.init(ctx);
  if (params.get('q')) render.setQuality(Number(params.get('q')));
  const lib = createCharacterLibrary(ctx);
  ctx.characters = lib;
  const patch = render.materials.patch.bind(render.materials);

  const dark = render.materials.world('concreteDark');
  const box = (c: [number, number, number], h: [number, number, number]) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(h[0] * 2, h[1] * 2, h[2] * 2), dark);
    mesh.position.set(...c);
    mesh.receiveShadow = true;
    render.scene.add(mesh);
  };
  box([0, -0.5, 0], [60, 0.5, 40]);
  box([0, 12, -16], [60, 12, 0.5]);
  const lights: BakedLight[] = [
    { position: new THREE.Vector3(-3, 4.2, 5), color: 0xeef3ff, intensity: 190, radius: 26 },
    { position: new THREE.Vector3(5, 3.0, 4), color: 0xb4ccff, intensity: 120, radius: 22 },
    { position: new THREE.Vector3(0, 1.4, 8), color: 0xc8d8ff, intensity: 110, radius: 22 },
    { position: new THREE.Vector3(-7, 5, -4), color: 0x70d8ff, intensity: 90, radius: 20 },
    { position: new THREE.Vector3(-16, 7, 6), color: 0xd8e6ff, intensity: 80, radius: 28 },
    { position: new THREE.Vector3(16, 7, 6), color: 0xd8e6ff, intensity: 80, radius: 28 },
  ];
  await render.bakeLightVolume({
    bounds: new THREE.Box3(new THREE.Vector3(-30, -1, -16), new THREE.Vector3(30, 20, 20)),
    lights,
    isSolid: (x, y, z) => y < 0 || z < -15.5 || y > 9 || Math.abs(x) > 24 || z > 16,
    voxelSize: 1.5,
  });
  render.passes.fog = false;

  let body: Character | null = null;
  const parts: SeveredPart[] = [];
  const extra: THREE.Object3D[] = [];
  /** World points to look at: the first cut on the body, and the end of the first loose limb. */
  const jointAt = new THREE.Vector3(0, 1.2, 0);
  const jointOut = new THREE.Vector3(1, 0, 0);
  const limbAt = new THREE.Vector3(1, 0.5, 0.6);
  const limbOut = new THREE.Vector3(0, 0, 1);
  let limbSize = 0.06;
  let shown: Shown = { arch: 'trooper', cuts: [], tears: [], old: false, lod: 0, burn: 0 };

  const clear = () => {
    for (const p of parts) { p.root.removeFromParent(); p.release(); }
    parts.length = 0;
    for (const o of extra) o.removeFromParent();
    extra.length = 0;
    if (body) { body.root.removeFromParent(); body.release(); body = null; }
  };

  const show = async (o: Partial<Shown> & { clay?: boolean }) => {
    clear();
    shown = { ...shown, ...o };
    const { arch, cuts, tears, old, lod, burn } = shown;
    if (o.clay) {
      // The model alone, as built: on a grey post of the unit limb's size.
      const joint = (cuts[0] ?? 'elbow') as LimbJoint;
      const fit: LimbFit = { r: [LIMB_R, LIMB_R], body: 0x565c66, limb: 0x565c66 };
      const group = new THREE.Group();
      group.position.set(0, 1.2, 0);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(LIMB_R * 0.99, LIMB_R * 0.99, 0.5, 40), patch(new THREE.MeshStandardMaterial({ color: 0x565c66, roughness: 0.82 })));
      post.position.y = -0.3;
      group.add(post);
      const mesh = buildLimbStump(joint, tears[0] ?? 'pull', (params.get('side') ?? 'body') as 'body' | 'limb', fit, { patch });
      if (lod) mesh.geometry = (await import('../gore/stumps/limbs')).limbStumpGeometry(joint, tears[0] ?? 'pull', (params.get('side') ?? 'body') as 'body' | 'limb', lod);
      group.add(mesh);
      render.scene.add(group);
      extra.push(group);
      jointAt.set(0, 1.2, 0);
      jointOut.set(0, 1, 0);
      limbSize = LIMB_R;
      return;
    }
    await lib.load([arch]);
    const c = lib.spawn(arch) as unknown as Character;
    c.root.position.set(0, 0, 0);
    render.scene.add(c.root);
    c.anim.treadmill = true;
    for (let i = 0; i < 3; i++) c.anim.update(1 / 60, 0);
    if (burn > 0) c.setBurn(burn);
    render.scene.updateMatrixWorld(true);
    body = c;
    const look = STUMP_FITS[arch]?.look;
    cuts.forEach((name, i) => {
      const bone = c.rig.bones.findIndex(b => b.name === name);
      const joint = limbJointOf(bone);
      if (bone < 0 || !joint) return;
      const tear = tears[i % Math.max(1, tears.length)] ?? 'pull';
      const part = c.spawnSevered(bone) as SeveredPart;
      parts.push(part);
      const fit = limbFitFor(arch, c.rig, bone);
      const mirror = limbIsRight(bone);
      const def = c.rig.bones[bone]!;
      if (old) c.hideLimb(bone);
      else {
        c.hideLimb(bone, false);
        const mesh = buildLimbStump(joint, tear, 'body', fit, { patch, look, mirror, charred: burn >= 0.5 });
        placeLimbStump(mesh, c.rig, bone, 'body');
        c.attachProp(def.parent, mesh, true);
        const end = buildLimbStump(joint, tear, 'limb', fit, { patch, look, mirror, charred: burn >= 0.5 });
        placeLimbStump(end, c.rig, bone, 'limb');
        part.mountEnd(bone, end, new THREE.Vector3(0, -(fit.r[0] + fit.r[1]) * 0.5, 0).applyQuaternion(end.quaternion));
      }
      // The loose limb lies beside him, its torn end toward the camera.
      const b = part.bones[bone]!;
      const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3();
      limbFrame(c.rig, bone, 'limb', x, y, z);
      b.quaternion.setFromUnitVectors(y, new THREE.Vector3(0.25, 0.35, 0.9).normalize());
      b.position.set(1 + i * 0.7, 0.55, 0.6 - i * 0.3);
      part.root.updateMatrixWorld(true);
      if (i === 0) {
        c.root.updateMatrixWorld(true);
        jointAt.set(def.offset[0], def.offset[1], def.offset[2]).applyMatrix4(c.bones[def.parent]!.matrixWorld);
        limbFrame(c.rig, bone, 'body', x, y, z);
        jointOut.copy(y).transformDirection(c.bones[def.parent]!.matrixWorld);
        limbAt.copy(b.position);
        limbOut.set(0.25, 0.35, 0.9).normalize();
        limbSize = (fit.r[0] + fit.r[1]) / 2;
      }
    });
    c.setLod(lod, true);
    for (const p of c.props) (p.object as THREE.Mesh).castShadow = true;
  };

  const setCamera = (view: string) => {
    const cam = render.camera;
    const h = body?.rig.height ?? 1.85;
    if (view === 'three') {
      cam.fov = 28;
      cam.position.set(h * 1.3, h * 0.66, h * 2.0);
      cam.lookAt(0, h * 0.52, 0);
    } else if (view === 'far') {
      cam.fov = 28;
      cam.position.set(6, 1.7, 29);
      cam.lookAt(0, h * 0.52, 0);
    } else {
      // Close on the cut: three quarters on to the way it faces, from in front and a little above.
      const limb = view === 'limb';
      const at = limb ? limbAt : jointAt;
      const out = limb ? limbOut : jointOut;
      const d = Math.max(0.3, limbSize * (Number(params.get('zoom') ?? 6.5)));
      const off = new THREE.Vector3().copy(out).multiplyScalar(0.62).add(new THREE.Vector3(0.25 * Math.sign(at.x || 1), 0.3, 0.72)).normalize();
      cam.fov = 30;
      cam.position.copy(at).addScaledVector(off, d);
      cam.lookAt(at);
    }
    cam.updateProjectionMatrix();
  };

  /**
   * A body's limbs read off its own mesh in the bind pose: at each joint, the half width and half depth of the limb just
   * past it across the stump's frame, and the colour baked on the vertices each side. What `LIMB_FITS` is made from.
   */
  const measure = async (arch: string) => {
    await lib.load([arch]);
    const c = lib.spawn(arch) as unknown as Character;
    c.root.position.set(0, 0, 0);
    c.root.updateMatrixWorld(true);
    const g = c.mesh.geometry;
    const pos = g.getAttribute('position'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), col = g.getAttribute('aColor');
    const rig = c.rig;
    const under = (bone: number, root: number): boolean => { for (let b = bone; b >= 0 && b < rig.bones.length; b = rig.bones[b]!.parent) if (b === root) return true; return false; };
    const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3(), p = new THREE.Vector3(), j = new THREE.Vector3();
    const out: Record<string, unknown> = {};
    const row = (bone: number, joint: LimbJoint) => {
      limbFrame(rig, bone, 'body', x, y, z);
      j.setFromMatrixPosition(c.bones[bone]!.matrixWorld);
      const scale = rig.height / 1.85;
      const parent = rig.bones[bone]!.parent;
      const root = joint === 'shoulder' || joint === 'hip', end = joint === 'wrist' || joint === 'ankle';
      // Where the limb is measured along the stump's axis: clear of the trunk at a shoulder or hip, and on the bone above
      // at a wrist or an ankle, whose own side is a fist or a boot.
      const [s0, s1] = root ? [0.045, 0.115] : end ? [-0.08, -0.02] : [0.015, 0.075];
      const xs: number[] = [], zs: number[] = [];
      const tone = [[0, 0, 0, 0], [0, 0, 0, 0]];
      for (let i = 0; i < pos.count; i++) {
        let w = 0, wp = 0;
        for (let k = 0; k < 4; k++) {
          if (under(si.getComponent(i, k), bone)) w += sw.getComponent(i, k);
          if (si.getComponent(i, k) === parent) wp += sw.getComponent(i, k);
        }
        p.fromBufferAttribute(pos, i).sub(j);
        const s = p.dot(y) / scale;
        if (Math.abs(p.dot(x)) > 0.25 * scale || Math.abs(p.dot(z)) > 0.25 * scale) continue;
        if ((end ? wp >= 0.5 : w >= 0.5) && s > s0 && s < s1) { xs.push(Math.abs(p.dot(x))); zs.push(Math.abs(p.dot(z))); }
        const t = wp >= 0.5 && s > -0.1 && s < -0.02 ? tone[0]! : w >= 0.5 && s > 0.02 && s < 0.1 ? tone[1]! : null;
        if (t) { t[0]! += col.getX(i); t[1]! += col.getY(i); t[2]! += col.getZ(i); t[3]!++; }
      }
      const pct = (v: number[], f: number) => { v.sort((a, b) => a - b); return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * f))]! : 0; };
      const hex = (t: number[]) => (t[3]! ? [t[0]!, t[1]!, t[2]!].map(v => Math.min(255, Math.round((v / t[3]!) * 255 * 1.45)).toString(16).padStart(2, '0')).join('') : '');
      // Nothing hung on a limb (a blade, a holster) makes it more than half as thick again as the capsule it is hit by.
      const cap = ((end ? rig.bones[parent]!.hit?.radius : rig.bones[bone]!.hit?.radius) ?? 0.06) * 1.5;
      const limb = hex(tone[1]!);
      return { rx: +Math.min(cap, pct(xs, 0.85)).toFixed(4), rz: +Math.min(cap, pct(zs, 0.85)).toFixed(4), n: xs.length, body: hex(tone[0]!) || limb, limb };
    };
    for (const [name, joint] of [['upperArm', 'shoulder'], ['foreArm', 'elbow'], ['hand', 'wrist'], ['thigh', 'hip'], ['shin', 'knee'], ['foot', 'ankle']] as const) {
      const l = row(rig.bones.findIndex(b => b.name === `${name}L`), joint), r = row(rig.bones.findIndex(b => b.name === `${name}R`), joint);
      out[joint] = { l, r };
    }
    c.release();
    return out;
  };

  /** The whole cast as a `LIMB_FITS` table, to paste into limbs.ts. */
  const measureAll = async () => {
    const lines: string[] = [];
    for (const arch of Object.keys(STUMP_FITS)) {
      if (!ARCHETYPES.some(a => a.id === arch)) continue;
      const m = await measure(arch) as Record<LimbJoint, { l: { rx: number; rz: number; body: string; limb: string }; r: { rx: number; rz: number; body: string; limb: string } }>;
      const cells = LIMB_JOINTS.map(joint => {
        const { l, r } = m[joint];
        const rx = ((l.rx + r.rx) / 2).toFixed(3), rz = ((l.rz + r.rz) / 2).toFixed(3);
        return `${joint}: [${rx}, ${rz}, 0x${l.body || l.limb || '1e2125'}, 0x${l.limb || l.body || '1e2125'}]`;
      });
      lines.push(`  ${arch}: { ${cells.join(', ')} },`);
    }
    return lines.join('\n');
  };

  if (params.get('bones') === '1') {
    // The long-bone shard kit (gore/bonekit.ts), each piece at the size a cut throws it, turned three ways.
    const { buildBoneKit } = await import('../gore/bonekit');
    const mat = patch(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.44, clearcoat: 0.3, clearcoatRoughness: 0.2, emissive: new THREE.Color(0x1c1812) }));
    let i = 0;
    for (const [, g] of buildBoneKit()) {
      for (let k = 0; k < 3; k++) {
        const m = new THREE.Mesh(g, mat);
        m.scale.setScalar(0.034);
        m.position.set((i - 1.5) * 0.14, 1.2 + (k - 1) * 0.12, 0);
        m.rotation.set(k * 1.3 + 0.3, k * 2.1 + i, k === 0 ? Math.PI / 2 : k * 0.7);
        m.castShadow = true;
        render.scene.add(m);
      }
      i++;
    }
    render.camera.fov = 30;
    render.camera.position.set(0.12, 1.3, 0.85);
    render.camera.lookAt(0, 1.2, 0);
    render.camera.updateProjectionMatrix();
    runLoop(ctx, () => { render.render(); }, () => ({ calls: render.drawCalls(), tris: render.triangles() }));
    return;
  }

  const cuts = (params.get('cut') ?? 'foreArmL').split(',').filter(Boolean);
  const tears = (params.get('tear') ?? 'pull').split(',').filter(Boolean) as LimbTear[];
  await show({
    arch: params.get('arch') ?? 'trooper', cuts, tears, old: params.get('old') === '1', lod: Number(params.get('lod') ?? 0),
    burn: Number(params.get('burn') ?? 0), clay: params.get('clay') === '1',
  });
  setCamera(params.get('view') ?? 'joint');

  (window as unknown as { __limbstumps: unknown }).__limbstumps = {
    show: async (o: Partial<Shown> & { clay?: boolean }, view?: string) => { await show(o); setCamera(view ?? params.get('view') ?? 'joint'); },
    camera: setCamera,
    measure,
    measureAll,
    tris: () => Object.fromEntries(LIMB_JOINTS.flatMap(j => LIMB_TEARS.flatMap(t => (['body', 'limb'] as const).map(s => [`${j}:${t}:${s}`, [0, 1, 2].map(l => limbStumpTriangles(j, t, s, l))])))),
    render,
    get body() { return body; },
    get shown() { return shown; },
  };

  runLoop(ctx, () => { render.render(); }, () => ({ calls: render.drawCalls(), tris: render.triangles(), ...shown }));
}
