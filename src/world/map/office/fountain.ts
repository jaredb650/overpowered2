import * as THREE from 'three';
import type { Ctx, LoopHandle } from '../../../core/contracts';
import { isOfficeDay } from '../../../contracts/officeTime';
import { FOUNTAIN as F } from './plan';

const TAU = Math.PI * 2;

// Tileable field of capillary waves. Two scrolling samples give crossed ripples and moving caustics.
function ripples(): THREE.DataTexture {
  const size = 128, bytes = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = (i % size) * TAU / size, y = Math.floor(i / size) * TAU / size;
    const a = Math.sin(x * 4 + y + 2 * Math.sin(y * 3)) + 0.5 * Math.cos(11 * y - x * 5);
    const b = Math.cos(y * 5 - x + 2 * Math.sin(x * 2)) + 0.5 * Math.sin(x * 14 + y * 9);
    bytes.set([128 + 82 * a, 128 + 82 * b, 255 * Math.exp(-6 * (a + b) ** 2), 255], 4 * i);
  }
  const t = new THREE.DataTexture(bytes, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const surface = /* glsl */`
  uniform float clock, daylight;
  uniform sampler2D waves;
  uniform vec3 stepAt;
  varying vec3 pos, worldPos;
  void main(){
    vec2 p = pos.xz;
    vec3 a = texture2D(waves, p*0.39 + clock*vec2(0.06,0.08)).rgb;
    vec3 b = texture2D(waves, p.yx*0.65 - clock*vec2(0.08,0.04)).rgb;
    float sector = 6.2831853 / ${F.jets}.0;
    float angle = floor(atan(p.y,p.x)/sector + 0.5)*sector;
    float d = length(p - ${F.landing} * vec2(cos(angle),sin(angle)));
    float wake = abs(length(p-stepAt.xy)-stepAt.z*2.3);
    float crest = exp(-wake*19.) * max(0.,1.-stepAt.z);
    float ring = sin(27.*d-clock*9.)*exp(-2.*d);
    vec3 n = normalize(vec3(0.32*(a.r+b.g-1.)+ring,1.,0.32*(a.g+b.r-1.)+crest));
    vec3 v = normalize(cameraPosition - worldPos);
    float f = pow(1.-clamp(dot(v,n),0.,1.),3.);
    float shine = pow(max(dot(reflect(-v,n),normalize(vec3(-0.3,0.9,0.4))),0.),32.);
    vec3 c = mix(mix(vec3(0.012,0.18,0.22),vec3(0.04,0.44,0.46),0.45*(a.b+b.b)+ring),mix(vec3(0.03,0.13,0.14),vec3(0.2,0.36,0.35),0.45*(a.b+b.b)+ring),daylight);
    c *= 0.54 + 0.46*daylight;
    c = mix(c,mix(vec3(0.154,0.317,0.414),vec3(0.5,0.52,0.46),daylight),f);
    float foam = 1.-smoothstep(0.06,0.42,d + (b.r-0.5)*0.26);
    gl_FragColor=vec4(c+vec3(0.68,0.95,1.)*(foam+shine+0.25*crest+0.18*ring),0.84+0.16*f);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// All instances share the same spray. Only the phase changes between frames.
const sprayPath = Array.from({ length: F.jets * 60 }, (_, i) => {
  const a = TAU * (i % F.jets) / F.jets;
  return {
    x: Math.cos(a), z: Math.sin(a), offset: i * 0.618034,
    radial: Math.sin(i * 17), side: Math.cos(i * 37), height: 0.28 + 0.21 * Math.sin(i),
  };
});

/** For the list of wet places (world/water.ts). */
export const POOL = F;

export class Fountain {
  readonly root = new THREE.Group();
  washing = false;
  wetness = 0;
  private readonly waves = ripples();
  private readonly clock = { value: 0 };
  private readonly stepAt = new THREE.Vector3(0, 0, 2);
  private readonly drops = new THREE.BufferAttribute(new Float32Array(3 * sprayPath.length), 3);
  private readonly prints: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>[] = [];
  private lastStep = new THREE.Vector3();
  private index = 0;
  private sound?: LoopHandle;
  private retry = 0;

  constructor(private ctx: Ctx) {
    this.root.name = 'Plaza • fountain';
    this.root.position.set(F.x, F.water, F.z);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(F.radius, 80).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { clock: this.clock, waves: { value: this.waves }, daylight: { value: Number(isOfficeDay()) }, stepAt: { value: this.stepAt } },
      vertexShader: 'varying vec3 pos, worldPos; void main(){pos=position; worldPos=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);}',
      fragmentShader: surface,
    }));
    pool.renderOrder = 1;
    this.root.add(pool);
    const arc = new THREE.CatmullRomCurve3(Array.from({ length: 25 }, (_, i) => {
      const u = i / 24;
      return new THREE.Vector3(0.75 + (F.landing - 0.75) * u, 0.1 * (1 - u) + 8.8 * u * (1 - u), 0);
    }));
    const jets = new THREE.InstancedMesh(new THREE.TubeGeometry(arc, 32, 0.042, 8, false), new THREE.ShaderMaterial({
      uniforms: { clock: this.clock, waves: { value: this.waves }, daylight: { value: Number(isOfficeDay()) } }, transparent: true, depthWrite: false,
      vertexShader: `varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec2 v; uniform float clock, daylight; uniform sampler2D waves;
        void main(){
          float t=texture2D(waves,vec2(v.x*2.-clock*1.6,v.y*0.23)).r;
          float glint=pow(abs(cos(v.y*6.283+0.5*t)),8.);
          gl_FragColor=vec4(mix(mix(vec3(0.08,0.56,0.77),vec3(0.6,0.55,0.45),daylight),mix(vec3(1.35),vec3(1.7,1.5,1.15),daylight),glint+0.45*t),0.39+0.44*t);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), F.jets);
    for (let i = 0; i < F.jets; i++) jets.setMatrixAt(i, new THREE.Matrix4().makeRotationY(TAU * i / F.jets));
    jets.renderOrder = 2;
    this.root.add(jets);
    const spray = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', this.drops), new THREE.PointsMaterial({
      color: 0xd4faff, size: 0.044, transparent: true, opacity: 0.68, depthWrite: false,
    }));
    spray.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5);
    spray.renderOrder = 3;
    this.root.add(spray);
    const sole = new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2);
    for (let i = 0; i < 10; i++) {
      const print = new THREE.Mesh(sole, new THREE.MeshBasicMaterial({ color: 0x185261, transparent: true, depthWrite: false }));
      print.visible = false;
      print.scale.set(0.087, 1, 0.165);
      this.prints.push(print);
      this.root.add(print);
    }
  }

  update(dt: number): void {
    const t = this.clock.value += dt;
    this.stepAt.z += dt;
    const p = this.ctx.player;
    const here = p?.alive && p.position;
    const x = here ? here.x - F.x : Infinity, z = here ? here.z - F.z : Infinity;
    const r = Math.hypot(x, z);
    if (r < 27 && !this.sound?.alive && t >= this.retry) {
      this.retry = t + 1;
      this.sound = this.ctx.audio?.startLoop?.('fountain_loop', { position: this.root.position, fadeIn: 0.4 });
    } else if (r > 30 && this.sound) {
      this.sound.stop(0.3);
      this.sound = undefined;
    }
    const enter = !this.washing;
    this.washing = !!here && here.y >= -0.1 && here.y < F.water + 0.1 && r < F.radius - 0.04;
    this.wetness = this.washing ? 1 : Math.max(0, this.wetness - dt / 14);
    if (this.washing) {
      this.ctx.viewmodel?.cleanBlood?.('wash');
      const sheath = this.ctx.weapons?.katanaSheath;
      if (sheath) sheath.bloody = false;
    }
    for (const print of this.prints) if (print.visible) {
      print.material.opacity -= dt * 0.13;
      print.visible = print.material.opacity > 0;
    }
    if (here && this.wetness && ((enter && this.washing) || (p.grounded && this.lastStep.distanceTo(here) > 1.25))) {
      this.lastStep.copy(here);
      if (this.washing) {
        this.stepAt.set(x, z, 0);
        this.ctx.audio?.play?.('fountain_step', { position: here, pitch: 1, volume: enter ? 1 : 0.68, pitchJitter: 0.14 });
      } else if (Math.abs(here.y) < 0.05 && r > 5.2) {
        const print = this.prints[this.index++ % this.prints.length]!;
        const side = this.index % 2 ? 0.13 : -0.13;
        print.position.set(x + side * Math.cos(p.yaw), 0.018 - F.water, z - side * Math.sin(p.yaw));
        print.rotation.y = p.yaw;
        print.visible = true;
        print.material.opacity = this.wetness * 0.58;
      }
    }
    if (r > 55) return;
    for (let i = 0; i < this.drops.count; i++) {
      const path = sprayPath[i]!;
      const phase = (t * 1.84 + path.offset) % 1;
      const h = 4 * phase * (1 - phase);
      const radial = F.landing + phase * 0.66 * path.radial;
      const side = path.side * phase * 0.58;
      this.drops.setXYZ(i, radial * path.x - side * path.z, h * path.height, radial * path.z + side * path.x);
    }
    this.drops.needsUpdate = true;
  }

  reset(): void {
    this.sound?.stop(0.1);
    this.sound = undefined;
    this.retry = 0;
    this.washing = false;
    this.wetness = 0;
    this.stepAt.z = 2;
    for (const print of this.prints) print.visible = false;
  }

  dispose(): void {
    this.reset();
    this.root.removeFromParent();
    this.waves.dispose();
    for (const m of this.root.children) if (m instanceof THREE.Mesh || m instanceof THREE.Points) {
      if (m instanceof THREE.InstancedMesh) m.dispose();
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
