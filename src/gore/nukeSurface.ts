import * as THREE from 'three';

// A detached palette lets an entire skeleton become loose bones in one draw.
// Keep the original bind vertices (including the actual skull and teeth).
export const JOINTS = 24;
const VERT = /* glsl */ `
attribute vec4 skinIndex, skinWeight;
#ifdef INSIDE
attribute vec4 aTint;
#else
attribute vec4 aColor, aMat;
#endif
uniform mat4 joints[${JOINTS}];
uniform vec4 state;
uniform vec4 wind;
uniform float loose;
varying vec3 p, n, tint, bind;
flat varying int part;
void main() {
  ivec4 ids = min(ivec4(skinIndex), ivec4(${JOINTS - 1}));
  mat4 m = joints[ids.x];
  if (loose < 0.5) m = m * skinWeight.x + joints[ids.y] * skinWeight.y
    + joints[ids.z] * skinWeight.z + joints[ids.w] * skinWeight.w;
  p = (m * vec4(position,1.)).xyz;
  n = mat3(m) * normal;
  bind = position;
#ifdef INSIDE
  part = int(aTint.a + 0.5) & 7;
  tint = aTint.rgb / 255.;
#else
  part = aMat.g > 0.5 ? 8 : 0;
  tint = pow(aColor.rgb,vec3(2.2)) * aColor.a;
  if (part == 8 || state.w == 3.) p.y -= state.x * (0.018 + 0.046 * fract(position.y * 3.1));
#endif
  vec4 eye = viewMatrix * vec4(p,1.);
  gl_Position = projectionMatrix * eye;
#ifdef INSIDE
  // Advance the depth only, never the silhouette. A wall in front still occludes the flash.
  if (state.y > 0.01) {
    eye.z = min(-0.08,eye.z + 0.37);
    vec4 clip = projectionMatrix * eye;
    gl_Position.z = clip.z / clip.w * gl_Position.w;
  }
#endif
}`;
const FRAG = /* glsl */ `
uniform vec4 state, wind;
uniform float fade;
uniform float loose;
varying vec3 p, n, tint, bind;
flat varying int part;
float hash(vec3 v) {
  v = fract(v * vec3(.1031,.1030,.0973));
  v += dot(v,v.yxz + 33.33);
  return fract((v.x+v.y)*v.z);
}
float noise(vec3 v) {
  vec3 i=floor(v),f=fract(v);
  f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
    mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+1.),f.x),f.y),f.z);
}
void main() {
  if(fade<1. && hash(floor(p*177.))>fade) discard;
  float heat=state.x, xray=state.y, tear=state.z;
  bool vapor=state.w==1., machine=state.w==3.;
  vec3 N=normalize(n);
  float face=clamp(.5-.5*dot(N,wind.xyz),0.,1.);
  float key=.28+.55*max(0.,dot(N,normalize(vec3(-.45,.88,.45))))+.28*face;
  float grain=noise(bind*74.);
  float fold=noise(bind*vec3(12.,22.,18.))*.66+grain*.34;
  float depth=clamp(.5+(dot(p,wind.xyz)-wind.w)*1.35,0.,1.);
  float sweep=.05+.48*depth+.34*(fold-.5)+.07*grain;
  float edge=abs(fold-.48);
  vec3 c;
#ifdef INSIDE
  bool bone=part==2 || part==6;
  if (!bone) {
    if (loose>.5 || xray>.01 || part!=1) discard;
    float last=sweep+.26+grain*.12;
    if (tear>last && (vapor || fold<.731)) discard;
    c=mix(vec3(.027,.005,.003),vec3(.25,.037,.012),fold*fold)*key;
    c+=vec3(1.7,.24,.012)*(1.-smoothstep(.0,.038,abs(last-tear)));
  } else {
    float soot=smoothstep(.42,.73,fold);
    c=mix(vec3(.53,.385,.22),vec3(.045,.024,.016),soot)*key*(.58+.65*grain);
    c=mix(c,vec3(.005,.002,.001)*key, smoothstep(.0,.25,xray));
  }
#else
  if(state.w==4. && bind.y>.16) discard;
  float last=sweep+.12-(part==8?.12:0.);
  if (tear>0. && tear>last) discard;
  float charcoal=smoothstep(.04,.65,heat+.24*(face-.5)+.28*(fold-.5));
  float split=(1.-smoothstep(.0,.017,edge))*smoothstep(.34,.55,grain);
  float metal=part==8 || machine ? 1. : 0.;
  c=mix(tint,vec3(.008,.005,.004)*(.4+grain*2.3),charcoal)*key;
  c+=vec3(1.35,.14,.003)*heat*(.09+.91*face)*(split+.11*metal*fold);
  float rim=1.-smoothstep(0.,.045,last-tear);
  if (tear>0.) c+=vec3(2.7,.36,.009)*rim;
  float flash=vapor ? heat : xray;
  c+=vec3(2.9,1.05,.22)*flash*(.28+face*.72)*(.55+fold);
  if (vapor) c+=vec3(4.,3.3,2.8)*heat*face*face;
#endif
  gl_FragColor=vec4(c,1.);
}`;

export class FlashSurface {
  readonly joints = Array.from({ length: JOINTS }, () => new THREE.Matrix4());
  readonly wind = new THREE.Vector4();
  readonly state = new THREE.Vector4();
  readonly fade = { value: 1 };
  readonly loose = { value: 0 };
  private readonly uniforms = {
    joints: { value: this.joints },
    state: { value: this.state },
    wind: { value: this.wind },
    loose: this.loose,
    fade: this.fade,
  };
  readonly skin = this.mesh(false);
  readonly inside = this.mesh(true);

  private mesh(inside: boolean) {
    const material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: this.uniforms,
      defines: inside ? { INSIDE: 1 } : {},
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(new THREE.BufferGeometry(), material);
    m.frustumCulled = false;
    m.visible = false;
    return m;
  }
}
