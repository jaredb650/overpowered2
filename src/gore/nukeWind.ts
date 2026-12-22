import * as THREE from 'three';
import { Fallout as F } from '../progression/callins/nukeBands';

// Two ragged edges of a curled strip. All movement, curling and cooling after release is on the GPU.
const VERT = /* glsl */ `
attribute vec4 start, drift;
uniform float now;
varying vec3 col;
void main(){
  float t=now-start.w;
  float seed=drift.w;
  float k=t/(.49+fract(seed*71.)*.65);
  if(t<0. || k>=1. || start.w<0.) { gl_Position=vec4(2.,2.,2.,1.); return; }
  float hot=step(1.,seed)-step(2.,seed);
  float sheet=step(.82,fract(seed))*(1.-step(1.,seed));
  float x=position.x;
  float size=(.012+.052*fract(seed*349.)+.057*sheet)*(1.-k*k);
  vec3 w=normalize(drift.xyz);
  vec3 side=normalize(cross(w,vec3(0.,1.,0.)));
  float a=seed*128.+t*13.+x*2.4;
  vec3 bend=side*sin(a)+vec3(0.,cos(a),0.);
  vec3 p=start.xyz+drift.xyz*t*(1.-.4*k);
  p+=bend*(size*position.y+.025*sin(11.*t+seed*43.));
  p+=w*x*size*(.75+sheet*(.43+1.75*fract(seed*63.))+sin(k*3.14)*.92);
  p.y+=size*(x*x-.4)*sin(a*.45)*.79;
  p+=bend*size*x*.55;
  p.y-=t*t*(2.+sheet*3.);
  vec3 soot=vec3(.006,.004,.003);
  float cool=clamp(k*2.6+fract(seed*7.)*.34,0.,1.);
  vec3 fire=mix(vec3(8.,5.8,3.6),vec3(5.,1.3,.02),smoothstep(.0,.32,cool));
  fire=mix(fire,vec3(1.8,.11,.002),smoothstep(.32,.65,cool));
  fire=mix(fire,soot,smoothstep(.65,.94,cool));
  col=mix(mix(soot,vec3(.12,.012,.004),sheet*(.4+.6*sin(a))),fire,hot);
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;

export class BlastWind {
  private readonly start = new THREE.InstancedBufferAttribute(new Float32Array(F.flakes * 4).fill(-1), 4);
  private readonly drift = new THREE.InstancedBufferAttribute(new Float32Array(F.flakes * 4), 4);
  private readonly clock = { value: 0 };
  private cursor = 0;
  private dirty = false;
  private until = -1;
  readonly mesh: THREE.Mesh;
  constructor() {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [-1, 0, 0, -0.65, 0.42, 0, -0.46, -0.31, 0, -0.16, 0.24, 0, 0.22, -0.46, 0, 0.54, 0.41, 0, 0.63, -0.12, 0, 1, 0.19, 0],
        3,
      ),
    );
    geo.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6, 5, 7, 6]);
    geo.setAttribute('start', this.start);
    geo.setAttribute('drift', this.drift);
    geo.instanceCount = F.flakes;
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        uniforms: { now: this.clock },
        side: THREE.DoubleSide,
        vertexShader: VERT,
        fragmentShader: 'varying vec3 col; void main(){gl_FragColor=vec4(col,1.);}',
      }),
    );
    this.mesh.frustumCulled = this.mesh.visible = false;
  }

  emit(now: number, p: THREE.Vector3, dir: THREE.Vector3, seed: number, hot: boolean, soot: boolean): void {
    const i = this.cursor;
    if (now - this.start.getW(i) < 1.14 && this.start.getW(i) >= 0) return;
    const v = F.wind * (0.48 + ((seed * 53) % 1)),
      cross = ((seed * 83) % 1) * 3 - 1.5;
    this.start.setXYZW(i, p.x, p.y, p.z, now);
    this.drift.setXYZW(i, v * dir.x + dir.z * cross, seed * 4 - 1.3, v * dir.z - dir.x * cross, seed + (hot ? 1 : soot ? 2 : 0));
    this.cursor = (i + 1) % F.flakes;
    this.dirty = true;
    this.until = now + 1.14;
  }
  update(now: number): void {
    this.mesh.visible = this.until > now;
    this.clock.value = now;
    if (this.dirty) {
      this.start.needsUpdate = this.drift.needsUpdate = true;
      this.dirty = false;
    }
  }
  clear(): void {
    this.until = -1;
    this.start.array.fill(-1);
    this.mesh.visible = false;
  }
}
