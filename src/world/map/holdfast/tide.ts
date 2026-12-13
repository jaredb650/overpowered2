/** Port traffic lives outside the navigable seawall. No extra rigid bodies or
 * per-frame light allocation. The same simulation clock drives the wake,
 * Fresnel lantern and the terns circling over the fish market. */
import * as THREE from 'three';
import type { Ctx, RadialListener } from '../../../core/contracts';
import { Geo, type Mat } from '../../kit/geo';
import type { DestructionManager } from '../../destruction';
import { EVAPORATORS } from './dockworks';
import { SEA } from './plan';
import { BEACON, FLUES } from './terminal';

function pilotBoat(material: (m: Mat) => THREE.Material): THREE.Group {
  const g = new Geo();
  g.setChunkBounds(-36, 72);
  // Frame stations measured from the squared stern. The gunwale sweeps up
  // to the bow. Port and starboard use the same ribs in opposite winding.
  const stations = [[-7, 2, 1.7], [-4, 2.45, 1.8], [3, 2.35, 2], [5.6, 1.7, 2.32], [7.9, 0.05, 2.67]] as const;
  for (let i = 1; i < stations.length; ++i) {
    const [a, w, h] = stations[i - 1]!, [b, v, y] = stations[i]!;
    g.use('steelDark').quad(a, h, w, b, y, v, b, y, -v, a, h, -w);
    for (const s of [1, -1]) {
      const u = s * w, t = s * v;
      const quad = (r: number, top: number, f: number, e: number) => {
        const p = [a, r * h, u * f, b, r * y, t * f, b, top * y, t * e, a, top * h, u * e] as const;
        if (s > 0) g.quad(...p);
        else g.quad(a, top * h, u * e, b, top * y, t * e, b, r * y, t * f, a, r * h, u * f);
      };
      g.use('paintRed').tint(0.74);
      quad(-0.38, 0.34, 0.76, 0.91);
      g.use('steelDark').tint(1);
      quad(0.34, 1, 0.91, 1);
      g.use('paintWhite').tint(0.96, 0.74, 0.37).cyl(a, h, u, b, y, t, 0.09, 0.09, 6, false, false);
      g.tint(1);
    }
  }
  g.use('steelDark').box(-6.94, 0.67, 0, 0.06, 0.99, 2);
  g.use('paintWhite').tint(0.91, 0.63, 0.26).box(0.8, 2.65, 0, 2.54, 1, 1.65);
  g.use('steelDark').tint(1).box(1.2, 4.2, 0, 1.94, 0.65, 1.49);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; ++i) {
      g.use('emissiveOrange').box(-0.21 + i * 0.94, 4.26, s * 1.5, 0.4, 0.41, 0.018);
      g.use('steelDark');
      g.cyl(-5.3 + 2.66 * i, 1.34, 2.25 * s, -5.3 + 2.66 * i, 1.34, 2.62 * s, 0.63, 0.63, 9);
    }
    g.use('steelDark').cyl(-2.7, 1.8, s, -3.4, 4.3, s, 0.4, 0.39, 7);
  }
  g.use('paintWhite').box(1.2, 4.98, 0, 2.2, 0.13, 1.9);
  g.use('steelDark').cyl(0, 4.98, 0, 0, 8.4, 0, 0.118, 0.068, 6);
  g.box(0, 7.1, 0, 0.09, 0.075, 1.72);
  g.use('emissiveWhite').box(0, 8.4, 0, 0.17, 0.19, 0.17);
  const group = g.finish(material);
  group.name = 'pilot-launch';
  for (const mesh of group.children) mesh.castShadow = false;
  return group;
}

/** The navigable channel and sheltered harbour meet at the lighthouse. Both
 * use one continuous world-space normal field and a wake in the boat's frame. */
function water() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    -650, 0, -112, 650, 0, -112, 650, 0, -740, -650, 0, -740,
    SEA.eastX, 0, 630, 650, 0, 630, 650, 0, -112, SEA.eastX, 0, -112,
  ], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  const mat = new THREE.ShaderMaterial({
    uniforms: { clock: { value: 0 }, keel: { value: new THREE.Vector4() } },
    vertexShader: `
      varying vec3 v;
      void main(){ v = (modelMatrix * vec4(position,1.)).xyz; gl_Position=projectionMatrix * viewMatrix * vec4(v,1.); }
    `,
    fragmentShader: `
      varying vec3 v;
      uniform float clock;
      uniform vec4 keel;
      void main(){
        vec2 p=v.xz;
        vec3 eye=cameraPosition-v;
        float d=length(eye);
        float t=clock;
        float swell=sin(dot(p,vec2(0.43,0.77))+t*1.25);
        float ripple=sin(p.y*1.26+p.x*0.31+swell*1.7-t*1.7);
        float chop=sin(p.x*2.18+p.y*3.48+t*3.64+ripple*2.4);
        vec2 slope=vec2(0.047*swell+0.07*chop,0.10*ripple+0.054*chop);
        vec3 n=normalize(vec3(slope.x,1.,slope.y));
        vec3 r=reflect(-normalize(eye),n);
        float sun=max(0.,dot(r,normalize(vec3(0.63,0.245,-0.76))));
        float glint=pow(sun,150.)+0.42*pow(sun,34.);
        vec3 sea=mix(vec3(0.016,0.064,0.101),vec3(0.19,0.14,0.20),1.-smoothstep(-0.15,0.63,r.y));
        sea+=vec3(1.75,0.71,0.27)*glint+0.016*ripple;
        vec2 offset=p-keel.xy;
        float astern=-dot(offset,keel.zw);
        float across=abs(dot(offset,vec2(-keel.w,keel.z)));
        float foam=1.-smoothstep(0.,1.05,abs(across-1.3-astern*.21+swell*.3));
        foam+=.9*(1.-smoothstep(.1,2.3,across))*smoothstep(6.,8.,astern);
        sea=mix(sea,vec3(.55,.74,.73),clamp(foam*(.62+.38*chop)*smoothstep(-6.,2.,astern)*(1.-smoothstep(8.,37.,astern)),0.,1.));
        gl_FragColor=vec4(mix(sea,vec3(.24,.173,.19), smoothstep(110.,450.,d)),1.);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = SEA.y + 0.085;
  mesh.name = 'brine-channel';
  return mesh;
}

/** A single draw for three small flocks. The outer wing lags at each
 * reversal. Their formation opens, climbs and beats faster after a blast. */
function terns() {
  const geometry = new THREE.BufferGeometry();
  const pos: number[] = [], colors: number[] = [];
  type Point = [number, number, number];
  const tri = (a: Point, b: Point, c: Point, color: number) => {
    pos.push(...a, ...b, ...c);
    for (let j = 0; j < 9; ++j) colors.push(color);
  };
  for (const side of [-1, 1]) {
    const shoulder: Point = [0, 0, 0.17], tail: Point = [0, 0, -0.36];
    const elbow: Point = [0.43 * side, 0.09, 0.21], wrist: Point = [0.38 * side, 0.08, -0.03];
    tri(shoulder, elbow, wrist, 0.7);
    tri(wrist, [0, 0, -0.09], shoulder, 0.63);
    tri(elbow, [side * 0.79, -0.02, -0.08], wrist, 0.47);
    tri([side * 0.79, -0.02, -0.08], [side * 0.91, -0.06, -0.19], wrist, 0.056);
    tri([0, 0.03, 0.33], [0.08 * side, 0, 0], tail, 0.66);
    tri([0, -0.06, 0.21], [0.08 * side, 0, 0], tail, 0.26);
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, vertexColors: true, uniforms: { t: { value: 0 }, startle: { value: new THREE.Vector3() } },
    vertexShader: `
      uniform float t;
      uniform vec3 startle;
      varying vec3 shade;
      void main(){
        float id=float(gl_InstanceID);
        float i=mod(id,7.);
        float s=id<7.?startle.x:id<14.?startle.y:startle.z;
        float beat=t*(8.+mod(i,3.)) + id*7.3;
        float stroke=(.15+.85*smoothstep(-.25,.45,sin(t*1.52+id*3.84))) + s*.44;
        float width=abs(position.x);
        float bend=sin(beat-.83*width)*.73*stroke;
        vec3 p=position;
        p.y+=width*sin(bend);
        p.x*=cos(bend);
        float theta=t*(.26+.02*mod(id,3.))+i*.078;
        float radius=20.+i*1.4+sin(id*59.)*(3.+6.*s);
        vec2 axis=vec2(cos(theta),sin(theta));
        vec3 ctr=id<7.?vec3(61.,20.,26.):id<14.?vec3(94.,17.,-82.):vec3(35.,27.,-131.);
        vec2 dir=vec2(-axis.y,axis.x);
        p.xz=axis*(radius+p.x)+dir*p.z;
        p.y+=sin(theta*3.+id)*1.25+i*.36+s*(9.+i);
        shade=color*vec3(.55,.48,.53)*(.94+.23*bend);
        gl_Position=projectionMatrix*viewMatrix*vec4(p+ctr,1.);
      }
    `,
    fragmentShader: 'varying vec3 shade; void main(){gl_FragColor=vec4(shade,1.);}',
  });
  const flock = new THREE.InstancedMesh(geometry, material, 21);
  flock.name = 'harbour-terns';
  flock.frustumCulled = false;
  return flock;
}

export function harbourLife(ctx: Ctx, material: (mat: Mat) => THREE.Material, destruction: DestructionManager) {
  const root = new THREE.Group(), pilot = pilotBoat(material), birds = terns(), tide = water();
  root.name = 'harbour-life';
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 7.7, 76, 20, 1, true), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying float amount; void main(){amount=uv.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying float amount; void main(){gl_FragColor=vec4(.99,.77,.49, .105*amount*amount);}',
  }));
  beam.geometry.translate(0, -38, 0).rotateZ(Math.PI / 2 - 0.083);
  beam.material.forceSinglePass = true;
  beam.position.set(BEACON.x, BEACON.y, BEACON.z);
  beam.name = 'fresnel-beam';
  root.add(tide, pilot, birds, beam);
  const plume = new THREE.Vector3();
  const since = [12, 12, 12];
  const alarm: RadialListener = (at, radius, force) => {
    if (force <= 0) return;
    for (let i = 0; i < 3; i++) {
      if (since[i]! < 6) continue;
      const dx = at.x - [61, 94, 35][i]!, dz = at.z - [26, -82, -131][i]!;
      if (dx * dx + dz * dz < (radius + 50) ** 2) since[i] = 0;
    }
  };
  ctx.physics.radialListeners?.add(alarm);
  let nextPuff = 0, stack = 0;
  const update = (time: number, dt: number) => {
    // The launch sails a closed oval. Its tangent sets both the wheelhouse
    // heading and the two diverging lines of foam behind it.
    const a = time * 0.063 - 0.24;
    const x = 85 + 47 * Math.sin(a), z = -131 + 10 * Math.cos(a);
    const heading = Math.atan2(10 * Math.sin(a), 47 * Math.cos(a));
    pilot.position.set(x, SEA.y + 0.085 + 0.083 * Math.sin(time * 1.64), z);
    pilot.rotation.set(0.026 * Math.cos(time * 1.12), heading, 0.019 * Math.sin(time * 1.9), 'YXZ');
    tide.material.uniforms.keel!.value.set(x, z, Math.cos(heading), -Math.sin(heading));
    tide.material.uniforms.clock!.value = birds.material.uniforms.t!.value = time;
    beam.rotation.y = -time * 0.52;
    for (let i = 0; i < 3; i++) {
      const age = since[i]! + dt;
      since[i] = age;
      birds.material.uniforms.startle!.value.setComponent(i, Math.min(1, age / 1.8) * Math.max(0, 1 - age / 10));
    }
    nextPuff -= dt;
    if (dt > 0 && nextPuff <= 0 && ctx.fx?.smokeWisp) {
      nextPuff = 0.125;
      const { x, z, height, tag } = EVAPORATORS[stack % EVAPORATORS.length]!;
      if (destruction.getCluster(tag)?.getNode('vent')?.state === 'intact') {
        ctx.fx.smokeWisp(plume.set(x, height + 3.91, z), 1.8, 0.69);
      }
      const [u, v, h] = FLUES[stack++ % FLUES.length]!;
      ctx.fx.smokeWisp(plume.set(u, h, v), 2.7, 0.58);
    }
  };
  const reset = () => { since.fill(12); nextPuff = 0; stack = 0; update(0, 0); };
  const dispose = () => {
    ctx.physics.radialListeners?.delete(alarm);
    birds.dispose();
    for (const m of [beam, birds, tide]) { m.geometry.dispose(); m.material.dispose(); }
    for (const child of pilot.children) (child as THREE.Mesh).geometry.dispose();
    root.removeFromParent();
  };
  reset();
  return { root, update, reset, dispose };
}
