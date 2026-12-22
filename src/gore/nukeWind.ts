import * as THREE from 'three';
import { Fallout as F } from '../progression/callins/nukeBands';

// Two ragged edges of a curled strip. All movement, curling and cooling after release is on the GPU.
const VERT = /* glsl */ `
attribute vec4 start, drift;
uniform float now;
varying vec3 col, world;
varying vec4 patchData;
void main(){
  float t=now-start.w;
  float seed=drift.w;
  float k=t/(.49+fract(seed*71.)*.65);
  if(t<0. || k>=1. || start.w<0.) { gl_Position=vec4(2.,2.,2.,1.); return; }
  float hot=step(1.,seed)-step(2.,seed);
  float sheet=step(.82,fract(seed))*(1.-step(1.,seed));
  float x=position.x, y=position.y;
  float shape=fract(seed*53.13);
  float chip=fract(seed*349.);
  float size=mix(.009+.032*chip*chip,.073+.054*chip,sheet)*(1.-k*k);
  float edge=fract(sin(seed*85.+x*23.+y*3.7)*891.);
  float taper=1.-abs(x)*(.22+.52*shape);
  vec3 w=normalize(drift.xyz);
  vec3 side=normalize(cross(w,vec3(0.,1.,0.)));
  vec3 up=cross(side,w);
  float roll=seed*171.+t*(9.+12.*shape);
  float pitch=seed*43.+t*(5.+chip*9.);
  vec3 axis=side*sin(roll)+up*cos(roll);
  vec3 width=cross(w,axis);
  vec3 lengthDir=w*cos(pitch)+axis*sin(pitch);
  vec3 normalDir=cross(width,lengthDir);
  vec3 p=start.xyz+drift.xyz*t*(1.-.4*k);
  p+=axis*.043*sin(13.*t+seed*43.);
  p+=size*lengthDir*((x+.21*(edge-.5))*(1.04+.71*shape));
  p+=size*width*(y*taper*(.21+.67*chip)*(.51+.77*edge)+.11*sin(6.*x+seed*41.));
  p+=size*normalDir*(.55*x*x*sin(roll)+.16*sin(x*5.+y*2.+pitch)+.19*y*x);
  patchData=vec4(x,y,sheet,shape);
  p.y-=t*t*(2.+sheet*3.);
  vec3 soot=vec3(.006,.004,.003);
  float cool=clamp(k*2.6+fract(seed*7.)*.34,0.,1.);
  vec3 fire=mix(vec3(8.,5.8,3.6),vec3(5.,1.3,.02),smoothstep(.0,.32,cool));
  fire=mix(fire,vec3(1.8,.11,.002),smoothstep(.32,.65,cool));
  fire=mix(fire,soot,smoothstep(.65,.94,cool));
  col=mix(soot,fire,hot);
  world=p;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;

const FRAG = /* glsl */ `
varying vec3 col, world;
varying vec4 patchData;
void main(){
  vec3 c=col;
  if(patchData.z>.5){
    vec2 uv=patchData.xy;
    float seed=patchData.w;
    vec3 n=normalize(cross(dFdx(world),dFdy(world)));
    float key=.38+.62*max(0.,dot(n,normalize(vec3(-.4,1.,.4))));
    float strip=.5+.5*sin(uv.y*73.+sin(uv.x*8.)*2.+seed*45.);
    float edge=1.-smoothstep(.52,.98,max(abs(uv.x),abs(uv.y))+.09*sin(32.*uv.x+19.*uv.y));
    float sheen=pow(max(0.,dot(n,normalize(cameraPosition-world+vec3(0.,1.,.1)))),10.);
    vec3 meat=mix(vec3(.035,.007,.004),vec3(.19,.007,.011),seed);
    c+=edge*((.57+.48*strip)*meat*key+vec3(.17,.078,.057)*strip*sheen);
  }
  gl_FragColor=vec4(c,1.);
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
    const patch = new THREE.PlaneGeometry(2, 2, 6, 2);
    geo.setAttribute('position', patch.getAttribute('position'));
    geo.setIndex(patch.index);
    geo.setAttribute('start', this.start);
    geo.setAttribute('drift', this.drift);
    geo.instanceCount = F.flakes;
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        uniforms: { now: this.clock },
        side: THREE.DoubleSide,
        vertexShader: VERT,
        fragmentShader: FRAG,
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
    this.drift.setXYZW(
      i,
      v * dir.x + dir.z * cross,
      seed * 4 - 1.3,
      v * dir.z - dir.x * cross,
      seed + (hot ? 1 : soot ? 2 : 0),
    );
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
