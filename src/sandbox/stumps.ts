/**
 * Viewer for the generic head and neck stumps (src/gore/stumps, docs/notes/stumps.md). Nothing here is wired into the game:
 * the page seats a stump on a real body by hiding that body's head itself.
 *
 *   /?sandbox=stumps&kind=brainpan&arch=trooper&view=three
 *
 *   kind   brainpan | jaw | shear | shell | spike | neckhole | none (the bare seat, for looking at what the body leaves)
 *   arch   an archetype to seat it on, or `bust` (default): alone on a grey clay neck, the clean studio view
 *   view   three | top | front | side | back | low | left | right (close, framed on the stump) | body | far
 *   zoom   closer by this much on a close view
 *   mirror 1 flips it left to right (the wirer's `scale.x = -1`)
 *   look   fresh | dead, overriding the archetype's palette
 *   old    1 shows what the game does today instead (its baked neck cap; its baked partial head, on the four
 *          archetypes that have one), for the before pictures
 *   foldneck  0 leaves the body's own neck under a partial stump, as `Gore.partialHead` does today
 *   q      render quality preset
 *
 * window.__stumps: show(kind, arch), camera(view), measure(arch) (neck and head sizes read off the real mesh), tris().
 */
import * as THREE from 'three';
import { createRenderSystem, type Renderer } from '../render';
import { makeCtx, runLoop } from './harness';
import { createCharacterLibrary, ARCHETYPES } from '../characters/index';
import type { Character } from '../characters/Character';
import { HumanoidBone as B } from '../characters/rig';
import type { BakedLight } from '../core/contracts';
import { buildStump, fitFor, STUMP_KINDS, stumpSeat, stumpTriangles, UNIT_HEAD, UNIT_NECK, type StumpFit, type StumpKind } from '../gore/stumps';

const COLLAPSED = 1e-5;

interface Cap { parentCap: number }
interface Guts { allBones: THREE.Bone[]; a: { model: { capByBone: Map<number, Cap> } } }

/** A grey clay neck and shoulders to show a stump on by itself, shaped to `fit`: the origin is the head joint. */
function bust(fit: StumpFit, render: Renderer): THREE.Mesh {
  const [rx, rz] = fit.neck;
  const r = (rx + rz) / 2;
  const pts = [
    [r * 0.92, 0.012], [r * 0.98, 0], [r * 1.0, -0.03], [r * 1.02, -0.07], [r * 1.12, -0.098], [r * 1.5, -0.118],
    [r * 2.3, -0.135], [r * 3.0, -0.165], [r * 3.2, -0.21], [r * 3.2, -0.26], [0, -0.26],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(pts, 48);
  g.scale(1, 1, rz / rx);
  g.computeVertexNormals();
  const m = render.materials.patch(new THREE.MeshStandardMaterial({ color: 0x565c66, roughness: 0.82, metalness: 0 }));
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export default async function stumps(params: URLSearchParams): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const render = (await createRenderSystem(canvas)) as Renderer;
  const ctx = makeCtx({ render });
  render.init(ctx);
  if (params.get('q')) render.setQuality(Number(params.get('q')));
  const lib = createCharacterLibrary(ctx);
  ctx.characters = lib;

  // A plain dark hall: the game's own light on the stump, nothing else to look at.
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
    // A closed room: most of the game is indoors, and an open sky lights wet flesh quite differently (`sky=1`).
    isSolid: (x, y, z) => y < 0 || z < -15.5 || (params.get('sky') !== '1' && (y > 9 || Math.abs(x) > 24 || z > 16)),
    voxelSize: 1.5,
  });
  render.passes.fog = false;

  let body: Character | null = null;
  let stand: THREE.Object3D | null = null;
  let stump: THREE.Mesh | null = null;
  /** The world point the camera looks round: the head joint, or the neck joint under a neck hole. */
  const at = new THREE.Vector3();
  let size = 1;
  let shown: { kind: StumpKind | 'none'; arch: string } = { kind: 'none', arch: 'bust' };

  const clear = () => {
    stump?.removeFromParent();
    stump = null;
    stand?.removeFromParent();
    stand = null;
    if (body) { body.root.removeFromParent(); body.release(); body = null; }
  };

  const show = async (kind: StumpKind | 'none', arch: string) => {
    clear();
    shown = { kind, arch };
    const look = params.get('look') as StumpFit['look'] | null;
    // The bust is the unit body in grey clay: no fit at all.
    const fit: StumpFit = arch === 'bust'
      ? { scale: 1, neck: [UNIT_NECK, UNIT_NECK], head: UNIT_HEAD, neckColor: 0x565c66, headColor: 0x565c66 }
      : { ...fitFor(arch) };
    if (look) fit.look = look;
    size = fit.scale;
    const seat = kind === 'none' ? 'head' : stumpSeat(kind);
    const old = params.get('old') === '1';
    const mesh = kind !== 'none' && !old ? buildStump(kind, fit, render.materials.patch.bind(render.materials)) : null;
    if (mesh && params.get('mirror') === '1') mesh.scale.x = -mesh.scale.x;
    if (arch === 'bust') {
      const group = new THREE.Group();
      // On the bust the head joint is 1.5 m up; a neck hole sits where the bust's neck is cut off, 0.045 m lower.
      group.position.set(0, 1.5, 0);
      const clay = bust(fit, render);
      group.add(clay);
      if (mesh) {
        if (seat === 'neck') { mesh.position.y = -0.045; }
        group.add(mesh);
      }
      render.scene.add(group);
      stand = group;
      at.set(0, seat === 'neck' ? 1.455 : 1.5, 0);
    } else {
      await lib.load([arch]);
      const c = lib.spawn(arch) as unknown as Character;
      c.root.position.set(0, 0, 0);
      render.scene.add(c.root);
      c.anim.treadmill = true;
      for (let i = 0; i < 30; i++) c.anim.update(1 / 60, 0);
      c.setLod(0, true);
      body = c;
      if (seat === 'head') {
        // What `Gore.partialHead` does: fold the head's skin away and put the stand-in on the head bone. With `old`, the
        // stand-in is the game's own baked partial head, where the archetype has one (side for `shear`, else top).
        let holder: THREE.Object3D = mesh ?? new THREE.Group();
        if (old) {
          const baked = await lib.prop(`${arch}HeadPartial${kind === 'shear' ? 'Side' : 'Top'}`);
          holder = baked.clone();
          holder.scale.setScalar(fit.scale);
        }
        // A stump brings its own neck, and three of the five are cut lower than the head joint: on a body whose neck is
        // skinned to the neck bone (the Husk) the real neck would stand up through the wound. Fold it away too.
        if (!old && params.get('foldneck') !== '0') c.standIn(B.neck, new THREE.Group());
        c.standIn(B.head, holder);
      } else {
        // A whole decapitation: the neck and head go. The game then shows its baked cap; here the new stump takes its place,
        // on the chest bone where the neck bone sat.
        c.hideLimb(B.neck);
        if (!old) {
          const guts = c as unknown as Guts;
          const cap = guts.a.model.capByBone.get(B.neck);
          if (cap) guts.allBones[cap.parentCap]!.scale.setScalar(COLLAPSED);
          if (mesh) {
            const neck = c.bones[B.neck]!;
            mesh.position.copy(neck.position);
            mesh.quaternion.copy(neck.quaternion);
            c.bones[B.chest]!.add(mesh);
          }
        }
      }
      render.scene.updateMatrixWorld(true);
      at.setFromMatrixPosition(c.bones[seat === 'head' ? B.head : B.neck]!.matrixWorld);
    }
    if (mesh) { mesh.castShadow = true; mesh.receiveShadow = true; }
    stump = mesh;
  };

  // Close views are directions: the camera stands off along one far enough to frame the stump, whatever its size and
  // whichever body it is on. `body` and `far` are positions in units of the body's scale, round `at`.
  const dirs: Record<string, [number, number, number]> = {
    three: [0.42, 0.52, 0.74], top: [0.02, 1, 0.16], front: [0, 0.2, 1], side: [1, 0.2, 0.04], back: [-0.38, 0.5, -0.78],
    low: [0.5, 0.1, 0.86], left: [0.82, 0.42, 0.4], right: [-0.7, 0.45, 0.56],
  };
  const wide: Record<string, [number, number, number, number, number, number, number]> = {
    body: [0.75, 0.2, 2.05, 0, -0.38, 0, 34],
    far: [1.6, 0.1, 6.5, 0, -0.5, 0, 30],
  };
  const bounds = new THREE.Box3();
  const sphere = new THREE.Sphere();
  const dir = new THREE.Vector3();
  const setCamera = (name: string) => {
    const w = wide[name];
    if (w) {
      const s = size;
      render.camera.fov = w[6];
      render.camera.updateProjectionMatrix();
      render.camera.position.set(at.x + w[0] * s, at.y + w[1] * s, at.z + w[2] * s);
      render.camera.lookAt(at.x + w[3] * s, at.y + w[4] * s, at.z + w[5] * s);
      return;
    }
    render.scene.updateMatrixWorld(true);
    if (stump) {
      bounds.setFromObject(stump);
      // Not the part of it that is inside the body.
      bounds.min.y = Math.max(bounds.min.y, at.y - 0.05 * size);
      bounds.getBoundingSphere(sphere);
    } else if (shown.kind !== 'neckhole' && shown.kind !== 'none') sphere.set(dir.copy(at).setY(at.y + 0.09 * size), 0.19 * size);
    else sphere.set(at, 0.16 * size);
    render.camera.fov = 26;
    render.camera.updateProjectionMatrix();
    dir.set(...(dirs[name] ?? dirs.three!)).normalize();
    const zoom = Number(params.get('zoom') ?? 1);
    render.camera.position.copy(sphere.center).addScaledVector(dir, (sphere.radius / Math.sin((13 * Math.PI) / 180)) * 0.9 / zoom);
    render.camera.lookAt(sphere.center);
  };

  /** Neck and head sizes read off the body's own mesh in its bind pose, at scale 1: what a fit is made from. */
  const measure = async (arch: string) => {
    await lib.load([arch]);
    const c = lib.spawn(arch) as unknown as Character;
    const scale = ARCHETYPES.find(a => a.id === arch)!.proportions.scale;
    c.root.updateMatrixWorld(true);
    const head = new THREE.Vector3().setFromMatrixPosition(c.bones[B.head]!.matrixWorld);
    const neck = new THREE.Vector3().setFromMatrixPosition(c.bones[B.neck]!.matrixWorld);
    const g = c.mesh.geometry;
    const pos = g.getAttribute('position');
    const si = g.getAttribute('skinIndex');
    const sw = g.getAttribute('skinWeight');
    const ring = (y0: number, y1: number, cx: number, cz: number, onHead: boolean) => {
      let x = 0, zf = 0, zb = 0, n = 0;
      for (let i = 0; i < pos.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) {
          const b = si.getComponent(i, k);
          if (b === B.neck || b === B.head || (!onHead && b === B.chest)) w += sw.getComponent(i, k);
        }
        if (w < 0.5) continue;
        const py = (pos.getY(i) - (onHead ? head.y : neck.y)) / scale;
        if (py < y0 || py > y1) continue;
        const px = (pos.getX(i) - cx) / scale, pz = (pos.getZ(i) - cz) / scale;
        if (Math.abs(px) > 0.2 || Math.abs(pz) > 0.2) continue;
        x = Math.max(x, Math.abs(px)); zf = Math.max(zf, pz); zb = Math.min(zb, pz); n++;
      }
      return { x: +x.toFixed(4), zf: +zf.toFixed(4), zb: +zb.toFixed(4), n };
    };
    // The body's own colours there, from the colour baked on each vertex: what a fit's `neckColor` and `headColor` start from.
    const col = g.getAttribute('aColor');
    const tone = (bone: number, y0: number, y1: number) => {
      let r = 0, gg = 0, b = 0, n = 0;
      for (let i = 0; i < pos.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === bone) w += sw.getComponent(i, k);
        const py = (pos.getY(i) - head.y) / scale;
        if (w < 0.5 || py < y0 || py > y1) continue;
        r += col.getX(i); gg += col.getY(i); b += col.getZ(i); n++;
      }
      return n ? '#' + [r, gg, b].map(v => Math.round((v / n) * 255).toString(16).padStart(2, '0')).join('') : null;
    };
    const out = {
      arch, scale,
      neckTone: tone(B.neck, -0.09, 0.01) ?? tone(B.head, -0.1, 0.0),
      headTone: tone(B.head, 0.0, 0.25),
      headJoint: head.toArray().map(v => +(v / scale).toFixed(4)),
      neckJoint: neck.toArray().map(v => +(v / scale).toFixed(4)),
      // Slices of the neck and head, heights from the head joint.
      atHead: ring(-0.012, 0.012, head.x, head.z, true),
      below: ring(-0.05, -0.03, head.x, head.z, true),
      atNeck: ring(-0.012, 0.012, neck.x, neck.z, false),
      neckUp: ring(0.03, 0.05, neck.x, neck.z, false),
      jaw: ring(0.02, 0.05, head.x, head.z, true),
      brow: ring(0.09, 0.12, head.x, head.z, true),
      top: (() => {
        let y = 0;
        for (let i = 0; i < pos.count; i++) {
          let w = 0;
          for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === B.head) w += sw.getComponent(i, k);
          if (w > 0.5) y = Math.max(y, (pos.getY(i) - head.y) / scale);
        }
        return +y.toFixed(4);
      })(),
    };
    c.release();
    return out;
  };

  const kind = (params.get('kind') ?? 'brainpan') as StumpKind | 'none';
  await show(kind, params.get('arch') ?? 'bust');
  setCamera(params.get('view') ?? 'three');

  (window as unknown as { __stumps: unknown }).__stumps = {
    show: async (k: StumpKind | 'none', arch: string, view?: string) => { await show(k, arch); setCamera(view ?? 'three'); },
    camera: setCamera,
    measure,
    kinds: STUMP_KINDS,
    tris: () => Object.fromEntries(STUMP_KINDS.map(k => [k, stumpTriangles(k)])),
    render,
    get shown() { return shown; },
    get stump() { return stump; },
    get body() { return body; },
    at,
  };

  runLoop(ctx, () => { render.render(); }, () => ({ calls: render.drawCalls(), tris: render.triangles(), ...shown }));
}
