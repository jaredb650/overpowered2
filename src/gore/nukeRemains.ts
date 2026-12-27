import * as THREE from 'three';
import { CG, type Ctx, type RayHit, type CharacterInstance } from '../core/contracts';
import { Fallout as F } from '../progression/callins/nukeBands';
import { JOINTS, type FlashSurface } from './nukeSurface';
import { HumanoidBone as H } from '../characters/rig';

const d = new THREE.Vector3(),
  down = new THREE.Vector3(0, -1, 0),
  up = new THREE.Vector3(0, 1, 0),
  lift = new THREE.Vector3();
const hit: RayHit = {
  point: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  distance: 0,
  surface: 'concrete',
  collider: null,
};
const rot = new THREE.Quaternion();
const one = new THREE.Vector3(1, 1, 1);

export function dice(i: number): number {
  let a = Math.imul(i ^ (i >>> 16), 0x7feb352d);
  a = Math.imul(a ^ (a >>> 15), 0x846ca68b);
  return ((a ^ (a >>> 16)) >>> 0) / 4294967296;
}

/**
 * Whether something stands between a body and the burst. A burst inside a building that comes apart gets no shelter from that kind of
 * wall: it goes with the blast, and one round the burst itself would otherwise shield the whole street.
 */
export function sheltered(ctx: Ctx, at: THREE.Vector3, zero: THREE.Vector3): boolean {
  d.subVectors(zero, at);
  d.y += F.fireballHeight;
  const length = d.length();
  if (length <= 0.2 || !ctx.physics.raycastInto(at, d.divideScalar(length), length - 0.1, CG.World, hit)) return false;
  const objects = ctx.world?.objects;
  if (!objects?.comesApart || !buried(ctx, zero)) return true;
  return !!ctx.physics.raycast(at, d, length - 0.1, CG.World, c => !objects.comesApart!(c));
}

/** Under a roof that comes apart. */
export function buried(ctx: Ctx, zero: THREE.Vector3): boolean {
  const objects = ctx.world?.objects;
  return !!objects?.comesApart && !!ctx.physics.raycast(lift.copy(zero).setY(zero.y + 0.5), up, 90, CG.World, c => objects.comesApart!(c));
}

/** The pressure breaks the joints, leaving each piece on a separate ballistic path.
 * Sweep the moving centre against the map. Resting pieces cost no physics steps. */
export class LooseBone {
  readonly centre = new THREE.Vector3();
  private readonly offset = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private w = 0;
  private size = 0;
  private rests = false;
  release(
    c: CharacterInstance,
    i: number,
    joint: THREE.Matrix4,
    wind: THREE.Vector3,
    seed: number,
    carry: THREE.Vector3,
  ): void {
    const bone = c.bones[i]!,
      shape = c.rig.bones[i]!.hit;
    this.centre.set(0, 0, 0);
    if (shape) this.centre.set(...shape.to).multiplyScalar(0.5);
    this.centre.applyMatrix4(bone.matrixWorld);
    this.offset.makeTranslation(-this.centre.x, -this.centre.y, -this.centre.z).multiply(joint);
    this.size = i === H.head ? 0.093 : i <= H.chest ? 0.085 : 0.031;
    const r = dice(seed),
      side = 3.7 * (dice(seed + 1) - 0.5);
    this.v.copy(carry).addScaledVector(wind, r * 2.4);
    this.v.x += side * wind.z;
    this.v.z -= side * wind.x;
    this.v.y += 0.65 + 2.8 * dice(seed + 2);
    this.axis.set(r - 0.5, dice(seed + 3) - 0.5, dice(seed + 4) - 0.5).normalize();
    this.w = 5 + 13 * dice(seed + 5);
    this.turn.identity();
    this.rests = false;
  }
  step(ctx: Ctx, joint: THREE.Matrix4, dt: number): void {
    if (this.rests) return;
    this.v.y -= F.gravity * dt;
    const speed = this.v.length();
    d.copy(this.v).divideScalar(Math.max(0.001, speed));
    if (ctx.physics.raycastInto(this.centre, d, speed * dt + this.size, CG.World, hit)) {
      this.centre.copy(hit.point).addScaledVector(hit.normal, this.size + 0.001);
      this.v.reflect(hit.normal).multiplyScalar(0.41);
      this.w *= 0.47;
      if (hit.normal.y > 0.55 && this.v.lengthSq() < 0.65) this.rests = true;
    } else this.centre.addScaledVector(this.v, dt);
    this.turn.premultiply(rot.setFromAxisAngle(this.axis, this.w * dt));
    joint.compose(this.centre, this.turn, one).multiply(this.offset);
  }
}

// Project the actual man's last silhouette along the ray, folding it onto the
// first wall behind him. The two receivers share a palette and clip at the seam.
export class BurnPrint {
  private readonly joints = Array.from({ length: JOINTS }, () => new THREE.Matrix4());
  private readonly ray = new THREE.Vector3();
  private readonly plane = new THREE.Vector4();
  private readonly floor = { value: 0 };
  private readonly fade = { value: 1 };
  readonly ground = this.make(false);
  readonly wall = this.make(true);
  private left = 0;
  private make(wall: boolean) {
    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      uniforms: {
        joints: { value: this.joints },
        ray: { value: this.ray },
        plane: { value: this.plane },
        floorY: this.floor,
        fade: this.fade,
        wall: { value: wall },
      },
      vertexShader: `
        attribute vec4 skinIndex, skinWeight;
        uniform mat4 joints[${JOINTS}];
        uniform vec3 ray;
        uniform vec4 plane;
        uniform float floorY;
        uniform bool wall;
        varying vec3 pt;
        varying float seam;
        void main(){
          ivec4 i=min(ivec4(skinIndex),ivec4(${JOINTS - 1}));
          vec3 v=((joints[i.x]*skinWeight.x+joints[i.y]*skinWeight.y+joints[i.z]*skinWeight.z+joints[i.w]*skinWeight.w)*vec4(position,1.)).xyz;
          float g=v.y-floorY;
          float t=dot(vec4(v,1.),plane)/max(.01,-dot(ray,plane.xyz));
          pt=v+ray*(wall?t:g);
          seam=wall?g-t:t-g;
          gl_Position=projectionMatrix*viewMatrix*vec4(pt,1.);
        }`,
      fragmentShader: `
        varying vec3 pt;
        varying float seam;
        uniform float fade;
        void main(){
          if(seam<0.) discard;
          float n=fract(sin(dot(floor(pt*135.),vec3(4.1,91.7,12.3)))*443.5);
          gl_FragColor=vec4(vec3(.002,.001,.0007)+n*.003,.65*fade);
        }`,
    });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    mesh.frustumCulled = mesh.visible = false;
    return mesh;
  }
  stamp(ctx: Ctx, at: THREE.Vector3, wind: THREE.Vector3, surface: FlashSurface): void {
    if (!ctx.physics.raycastInto(at, down, 5, CG.World, hit) || hit.normal.y < 0.92) return;
    this.floor.value = hit.point.y + 0.006;
    this.ray.copy(wind).multiplyScalar(F.shadowStretch).setY(-1);
    this.plane.set(0, 0, 0, 10);
    this.wall.visible = false;
    if (ctx.physics.raycastInto(at, wind, F.wallReach, CG.World, hit) && Math.abs(hit.normal.y) < 0.25) {
      const n = hit.normal;
      this.plane.set(n.x, n.y, n.z, -n.dot(hit.point) - 0.008);
      this.wall.visible = true;
    }
    for (let i = 0; i < JOINTS; i++) this.joints[i]!.copy(surface.joints[i]!);
    this.ground.geometry = this.wall.geometry = surface.skin.geometry;
    this.ground.visible = true;
    this.left = F.keep;
    this.fade.value = 1;
  }
  step(dt: number): void {
    if (this.left <= 0) return;
    this.left -= dt;
    this.fade.value = Math.min(1, this.left);
    if (this.left <= 0) this.ground.visible = this.wall.visible = false;
  }
}

// Borrow the actual prop's geometry. The character can return to the pool as soon
// as its bones part without taking the hot helmet or shield with it.
export class HotGear {
  readonly mesh = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { heat: { value: 0 } },
      vertexShader: `
      uniform float heat;
      varying vec3 n, p;
      void main() {
        p=position;
        n=normalMatrix*normal;
        vec4 world=modelMatrix*vec4(position,1.);
        world.y-=heat*(.018+.062*clamp(.5-position.y,0.,1.));
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
      fragmentShader: `
      varying vec3 n, p;
      uniform float heat;
      void main() {
        float scale=sin(22.*p.y+sin(38.*p.x+17.*p.z))*sin(42.*p.z+15.*p.y);
        float lit=.5+.45*normalize(n).y;
        vec3 c=vec3(.049,.038,.034)*lit;
        c+=heat*vec3(1.22,.122,.005)*(.12*lit+smoothstep(.55,.96,scale));
        gl_FragColor=vec4(c,1.);
      }`,
    }),
  );
  private readonly motion = new LooseBone();
  private object: THREE.Mesh | null = null;
  private bone = 0;
  private flying = false;
  constructor() {
    this.mesh.matrixAutoUpdate = false;
    this.mesh.frustumCulled = this.mesh.visible = false;
  }
  attach(object: THREE.Mesh, bone: number): void {
    this.object = object;
    this.mesh.geometry = object.geometry;
    this.bone = bone;
    this.flying = false;
  }
  step(
    ctx: Ctx,
    c: CharacterInstance | null,
    wind: THREE.Vector3,
    carry: THREE.Vector3,
    uid: number,
    heat: number,
    tear: number,
    dt: number,
  ): void {
    if (!this.object) return;
    this.mesh.visible = true;
    this.mesh.material.uniforms.heat!.value = heat;
    if (!this.flying && c) {
      this.mesh.matrix.copy(this.object.matrixWorld);
      if (tear > 0) {
        this.motion.release(c, this.bone, this.mesh.matrix, wind, uid * 77 + this.bone, carry);
        this.flying = true;
      }
    }
    if (this.flying) this.motion.step(ctx, this.mesh.matrix, dt);
    this.mesh.matrixWorldNeedsUpdate = true;
  }
  clear(): void {
    this.object = null;
    this.mesh.visible = false;
  }
}
