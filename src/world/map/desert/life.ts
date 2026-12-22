/**
 * What moves in Surplus when nobody is shooting: sand running low over the ground, two dust devils, vultures that lift when something
 * blows up, flags, and the wind pumps' wheels. Pictures only: nothing here collides, and everything is a handful of draws.
 */
import * as THREE from 'three';
import type { Ctx, RadialListener } from '../../../core/contracts';
import type { Mat } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import type { Scenery } from '../spec';
import { skin } from '../holdfast/fittings';
import { pole, put, type Dye } from './craft';
import { DESERT_PALETTE } from './dunes';
import { groundY, laneX } from './land';
import { WALL_TOWERS } from './plan';

const { sin, cos, max, min, abs, PI } = Math;
const POLE: Dye = [0.55, 0.42, 0.3];

/** Wind pumps: foot, tower height, which way the wheel faces. */
export const WIND_PUMPS = [
  { x: -46.5, z: -36, y: 0, h: 11, yaw: 0.7 }, { x: 46.8, z: -30, y: 0, h: 9.6, yaw: 0.9 }, { x: -58, z: 250, y: groundY(-58, 250), h: 8.6, yaw: 0.6 },
] as const;
const WIND = { x: 0.92, z: -0.39 } as const;

/** The pumps' lattice towers, tanks and gear heads. The wheels are hung on them by `desertLife`. */
export function windPumps(k: Kit): void {
  const g = k.geo;
  for (const p of WIND_PUMPS) {
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      k.beam(p.x + sx * 1.15, p.y, p.z + sz * 1.15, p.x + sx * 0.16, p.y + p.h, p.z + sz * 0.16, 0.06, 0.06, 'rust');
      k.collide(p.x + sx * 1.05, p.y + 1.2, p.z + sz * 1.05, 0.14, 1.2, 0.14, 'metal', false);
    }
    for (let j = 1; j < 6; j++) {
      const t = j / 6, w = 1.15 - 0.99 * t, y = p.y + p.h * t;
      for (const [ax, az, bx, bz] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]] as const) {
        k.beam(p.x + ax * w, y, p.z + az * w, p.x + bx * w, y, p.z + bz * w, 0.03, 0.03, 'rust');
        if (j < 5) k.beam(p.x + ax * w, y, p.z + az * w, p.x + bx * (w - 0.165), y + p.h / 6, p.z + bz * (w - 0.165), 0.02, 0.02, 'rust');
      }
    }
    g.use('steelDark').tint(0.7).bevel(p.x, p.y + p.h + 0.15, p.z, 0.22, 0.24, 0.22, 0.05);
    g.use('steelDark').tint(0.8).cyl(p.x, p.y, p.z, p.x, p.y + p.h, p.z, 0.035, 0.035, 5);
    g.tint(1);
  }
}

/** A pump's wheel, its axle on +Z: twenty pitched blades in two hoops, some gone. */
function wheelShape(): THREE.BufferGeometry {
  return skin(g => {
    const R = 1.75;
    for (let i = 0; i < 20; i++) {
      if (i === 6 || i === 7 || i === 15) continue;
      const v = 0.62 + 0.24 * ((i * 7) % 5) / 5;
      g.push(0, 0, 0, 0, (i / 20) * PI * 2);
      g.push(R * 0.68, 0, 0, 0, 0, 0.55);
      g.tint(v, v * (i % 4 ? 0.9 : 0.6), v * (i % 4 ? 0.78 : 0.44)).box(0, 0, 0, R * 0.32, 0.2, 0.012);
      g.pop();
      g.pop();
    }
    g.tint(0.42, 0.34, 0.28);
    for (const r of [R * 0.4, R * 0.96]) for (let i = 0; i < 24; i++) {
      const a = (i / 24) * PI * 2, b = ((i + 1) / 24) * PI * 2;
      g.cyl(cos(a) * r, sin(a) * r, 0, cos(b) * r, sin(b) * r, 0, 0.022, 0.022, 4, false, false);
    }
    for (let i = 0; i < 5; i++) { const a = (i / 5) * PI * 2; g.cyl(0, 0, 0.05, cos(a) * R, sin(a) * R, 0, 0.026, 0.02, 4); }
    g.cyl(0, 0, -0.35, 0, 0, 0.18, 0.09, 0.12, 8);
  });
}

/** The tail that holds a wheel to the wind. */
function vaneShape(): THREE.BufferGeometry {
  return skin(g => {
    g.tint(0.42, 0.34, 0.28).box(0, 0, -1.1, 0.03, 0.04, 1);
    g.tint(0.62, 0.12, 0.08);
    for (const s of [1, -1]) { g.push(s * 0.008, 0, -2.2, s > 0 ? PI / 2 : -PI / 2); g.quad(-0.55, -0.34, 0, 0.55, -0.42, 0, 0.55, 0.5, 0, -0.55, 0.34, 0); g.pop(); }
  });
}

/** Flags: [x, y, z, width, height, dye]. Each on its own pole. */
const FLAGS: readonly (readonly [number, number, number, number, number, number])[] = [
  [-8.35, 13.2, 62, 2.6, 1.5, 0], [8.35, 13.2, 62, 2.6, 1.5, 0],
  ...WALL_TOWERS.map((t, i) => [t.x + 2.2, t.height + 5, t.z - 1.6, 1.7, 1, i % 2 ? 1 : 0] as const),
  [-38, 11, -141.5, 2, 1.2, 0], [38, 11, -141.5, 2, 1.2, 1], [0, 21.6, -221, 3, 1.7, 0], [-23, 10.4, -210, 1.8, 1.1, 1], [23, 10.4, -210, 1.8, 1.1, 1],
];

/** The poles the flags fly from, where the thing below is not one already. */
export function flagPoles(k: Kit): void {
  for (const [i, [x, y, z, , h]] of FLAGS.entries()) {
    const foot = i < 2 ? 8.1 : i < 8 ? WALL_TOWERS[i - 2]!.height + 2.8 : i < 10 ? 7.2 : i === 10 ? 18.4 : 0;
    put(k.geo, 'sand', x, (foot + y + h * 0.5) / 2, z, 0, g => pole(g, 0.05, (y + h * 0.5 - foot) / 2, POLE, i));
  }
}

function flags(): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const pos: number[] = [], at: number[] = [], col: number[] = [], idx: number[] = [], nu = 12, nv = 5;
  const yaw = Math.atan2(-WIND.z, WIND.x), dx = cos(yaw), dz = -sin(yaw);
  for (const [f, [x, y, z, w, h, d]] of FLAGS.entries()) {
    const c = DESERT_PALETTE.dyes[d]!, b = DESERT_PALETTE.dyes[3]!, base = pos.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv, tail = u > 0.86 ? abs(v - 0.5) * 0.24 : 0;
      pos.push(x + dx * w * (u - tail * 0.4), y - h * 0.5 + h * v, z + dz * w * (u - tail * 0.4));
      at.push(u, v, f);
      const q = v < 0.2 || v > 0.8 ? b : c;
      col.push(q[0], q[1], q[2]);
      if (i && j) { const a = base + j * (nu + 1) + i; idx.push(a - nu - 2, a - nu - 1, a, a - nu - 2, a, a - 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('at', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, vertexColors: true, uniforms: { t: { value: 0 }, side: { value: new THREE.Vector3(-dz, 0, dx) } },
    vertexShader: `
      uniform float t; uniform vec3 side; attribute vec3 at; varying vec3 dye; varying float far;
      void main(){
        float ph=t*(6.2+.5*sin(at.z))-at.x*7.5+at.z*2.1, amp=.32*at.x;
        vec3 p=position+side*(sin(ph)+.35*sin(ph*2.3+at.y*2.))*amp;
        p.y-=.22*at.x*at.x*(1.+.5*sin(t*.7+at.z));
        float slope=cos(ph)*.55*smoothstep(0.,.3,at.x);
        dye=color*(.86+.42*slope)*vec3(1.12,1.,.86);
        vec4 e=viewMatrix*vec4(p,1.); far=-e.z; gl_Position=projectionMatrix*e;
      }`,
    fragmentShader: 'varying vec3 dye; varying float far; void main(){ float d=.94*(1.-exp(-max(0.,far-115.)*.00154)); gl_FragColor=vec4(mix(dye,vec3(.71,.46,.34),d),1.); }',
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'desert-flags';
  mesh.frustumCulled = false;
  return mesh;
}

/** Vultures: nine over the town, six over the road. They bank in slow circles and climb after a blast. */
function vultures(): THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const pos: number[] = [], shade: number[] = [];
  const tri = (v: number, ...p: number[]) => { pos.push(...p); shade.push(v, v, v); };
  for (const s of [-1, 1]) {
    tri(0.13, 0, 0, 0.3, s * 0.9, 0.05, 0.34, s * 0.2, 0, -0.2);
    tri(0.1, s * 0.9, 0.05, 0.34, s * 1.0, 0.04, -0.18, s * 0.2, 0, -0.2);
    for (let i = 0; i < 4; i++) tri(0.07, s * (0.95 + i * 0.02), 0.05, 0.3 - i * 0.13, s * (1.55 - i * 0.1), 0.12, 0.2 - i * 0.2, s * 0.96, 0.05, 0.2 - i * 0.13);
    tri(0.15, 0, 0.05, 0.42, s * 0.12, 0, 0, 0, 0, -0.5);
    tri(0.11, s * 0.12, 0, -0.1, s * 0.22, 0, -0.75, 0, 0, -0.45);
  }
  tri(0.5, -0.05, 0.03, 0.4, 0.05, 0.03, 0.4, 0, 0.01, 0.62);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { t: { value: 0 }, startle: { value: 0 } },
    vertexShader: `
      uniform float t; uniform float startle; attribute float shade; varying float v; varying float far;
      void main(){
        float id=float(gl_InstanceID), k=mod(id*7.,9.);
        vec3 ctr=id<9.?vec3(-12.,46.,-10.):vec3(34.,38.,226.);
        float R=16.+k*3.1+12.*startle, th=t*(.16+.012*k)*(1.+.8*startle)+id*2.4;
        vec2 ax=vec2(cos(th),sin(th)), dir=vec2(-ax.y,ax.x);
        float flap=smoothstep(.72,.95,sin(t*.33+id*4.))+startle;
        vec3 p=position; float w=abs(p.x);
        p.y+=w*w*(.16+.34*flap*sin(t*7.+id));
        p.y+=p.x*.34;
        p.xz=ax*(R-p.x)+dir*p.z;
        p.y+=k*1.7+2.*sin(t*.11+id)+startle*(10.+k);
        v=shade;
        vec4 e=viewMatrix*vec4(p+ctr,1.); far=-e.z; gl_Position=projectionMatrix*e;
      }`,
    fragmentShader: 'varying float v; varying float far; void main(){ float d=.7*(1.-exp(-far*.004)); gl_FragColor=vec4(mix(vec3(v,v*.85,v*.75),vec3(.62,.47,.42),d),1.); }',
  });
  const mesh = new THREE.InstancedMesh(g, m, 15);
  mesh.name = 'desert-vultures';
  mesh.frustumCulled = false;
  return mesh;
}

const NOISE = `
  float h2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }`;

const SHEETS = 26, REACH = 52;

/** Sand running along the ground: long low ribbons that keep near the player, lie on the slope and fade at both ends. */
function sandSheets(): THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const g = new THREE.PlaneGeometry(1, 1, 12, 1);
  g.rotateX(-PI / 2);
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { t: { value: 0 }, gust: { value: 1 } },
    vertexShader: `
      uniform float t; varying vec2 q; varying float id; varying float far;
      void main(){ q=uv; id=float(gl_InstanceID);
        vec4 w=instanceMatrix*vec4(position,1.); w.y+=.05*sin(q.x*9.+t*3.+id);
        vec4 e=viewMatrix*w; far=-e.z; gl_Position=projectionMatrix*e; }`,
    fragmentShader: `
      uniform float t; uniform float gust; varying vec2 q; varying float id; varying float far; ${NOISE}
      void main(){
        float a=n2(vec2(q.x*5.-t*1.9,q.y*7.+id*9.))*.6+n2(vec2(q.x*14.-t*4.4,q.y*23.+id*3.))*.4;
        a=smoothstep(.44,.86,a)*smoothstep(0.,.25,q.x)*smoothstep(1.,.6,q.x)*smoothstep(0.,.3,q.y)*smoothstep(1.,.7,q.y);
        a*=smoothstep(1.2,5.,far)*(1.-smoothstep(34.,52.,far));
        gl_FragColor=vec4(.96,.78,.56,a*.34*gust);
      }`,
  });
  const mesh = new THREE.InstancedMesh(g, m, SHEETS);
  mesh.name = 'blowing-sand';
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}

/** A dust devil: a leaning funnel of turning sand. */
function devilMesh(): THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial> {
  const g = new THREE.CylinderGeometry(3.6, 0.7, 24, 22, 14, true);
  g.translate(0, 12, 0);
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { t: { value: 0 } },
    vertexShader: `
      uniform float t; varying vec2 q; varying float edge;
      void main(){ q=uv; vec3 p=position; float h=p.y/24.;
        p.xz*=1.+.22*sin(h*9.-t*2.6)+.35*h*h; p.x+=2.4*h*h*sin(t*.5)+.5*sin(h*6.-t*2.); p.z+=1.8*h*h*cos(t*.37);
        vec4 e=modelViewMatrix*vec4(p,1.); vec3 n=normalize(normalMatrix*vec3(position.x,0.,position.z)); edge=abs(dot(n,normalize(-e.xyz)));
        gl_Position=projectionMatrix*e; }`,
    fragmentShader: `
      uniform float t; varying vec2 q; varying float edge; ${NOISE}
      void main(){ float s=q.x*8.; float a=n2(vec2(s*2.-t*3.6+q.y*7.,q.y*6.-t*.9))*.65+n2(vec2(s*5.-t*6.+q.y*15.,q.y*13.-t*1.4))*.35;
        a=smoothstep(.3,.8,a)*edge*smoothstep(0.,.06,q.y)*(1.-smoothstep(.45,1.,q.y));
        gl_FragColor=vec4(.86,.64,.44,a*.42); }`,
  });
  m.forceSinglePass = true;
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'dust-devil';
  return mesh;
}

export function desertLife(ctx: Ctx, material: (mat: Mat) => THREE.Material): Scenery {
  const root = new THREE.Group();
  root.name = 'desert-life';
  const birds = vultures(), flag = flags(), sheets = sandSheets(), devils = [devilMesh(), devilMesh()];
  const wheel = wheelShape(), vane = vaneShape(), iron = material('paintWhite');
  const heads = WIND_PUMPS.map(p => {
    const head = new THREE.Group(), w = new THREE.Mesh(wheel, iron), v = new THREE.Mesh(vane, iron);
    head.position.set(p.x, p.y + p.h + 0.18, p.z);
    w.position.z = 0.46;
    w.castShadow = v.castShadow = true;
    head.add(w, v);
    root.add(head);
    return { head, wheel: w, yaw: p.yaw };
  });
  root.add(birds, flag, sheets, ...devils);

  // Sheets are placed in a square round the camera and wrap as it moves, so the same few always lie where the player looks.
  const slot = Array.from({ length: SHEETS }, (_, i) => ({ x: ((i * 0.618) % 1) * REACH * 2, z: ((i * 0.381 + 0.17) % 1) * REACH * 2, l: 7 + (i % 5) * 2.2, w: 1.5 + (i % 4) * 0.7 }));
  const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), E = new THREE.Euler();
  const heading = Math.atan2(-WIND.z, WIND.x), span = REACH * 2;
  const wrap = (v: number) => ((v % span) + span) % span - REACH;
  let since = 99;
  const alarm: RadialListener = (_at, radius, force) => { if (force > 0 && radius > 3 && since > 7) since = 0; };
  ctx.physics.radialListeners?.add(alarm);

  // The flags and wheels go with the town they stand on.
  let town: THREE.Object3D | undefined;
  const update = (time: number, dt: number): void => {
    since += dt;
    town ??= ctx.render.scene.getObjectByName?.('fragile-dressing');
    flag.visible = town?.visible ?? true;
    for (const h of heads) h.head.visible = flag.visible;
    birds.material.uniforms.t!.value = flag.material.uniforms.t!.value = sheets.material.uniforms.t!.value = time;
    birds.material.uniforms.startle!.value = min(1, since / 1.5) * max(0, 1 - since / 11);
    const gust = 0.62 + 0.38 * sin(time * 0.23) * sin(time * 0.071 + 1);
    for (const [i, h] of heads.entries()) {
      h.head.rotation.y = h.yaw + 0.16 * sin(time * 0.21 + i * 2);
      h.wheel.rotation.z = -time * (1.1 + 0.2 * i) - 0.9 * sin(time * 0.23);
    }
    const cam = ctx.render.camera.position;
    // Under a roof (the sewer, the cave, the hold) no sand runs.
    const under = cam.y < -0.6 || (abs(cam.x) < 13 && cam.z < -148 && cam.z > -203) || (abs(cam.x) < 3.6 && cam.z < -217 && cam.z > -266);
    sheets.visible = !under && cam.y < 26;
    sheets.material.uniforms.gust!.value = gust;
    if (sheets.visible) {
      for (let i = 0; i < SHEETS; i++) {
        const s = slot[i]!, run = time * (4.6 + (i % 3) * 0.9);
        const x = cam.x + wrap(s.x + run * WIND.x - cam.x), z = cam.z + wrap(s.z + run * WIND.z - cam.z), y = groundY(x, z);
        const ex = WIND.x * s.l * 0.5, ez = WIND.z * s.l * 0.5;
        const tilt = Math.atan2(groundY(x + ex, z + ez) - groundY(x - ex, z - ez), s.l);
        P.set(x, y + 0.2, z);
        M.compose(P, Q.setFromEuler(E.set(0, heading, tilt, 'YZX')), S.set(s.l, 1, s.w));
        sheets.setMatrixAt(i, M);
      }
      sheets.instanceMatrix.needsUpdate = true;
    }
    for (const [i, d] of devils.entries()) {
      // Each walks a long loop out on the flats, well off the road.
      const a = time * 0.021 + i * 2.6, z = 210 + 95 * sin(a + i), x = laneX(z) + (i ? 1 : -1) * (74 + 22 * cos(a * 1.7));
      d.position.set(x, groundY(x, z) - 0.3, z);
      d.material.uniforms.t!.value = time + i * 20;
    }
  };
  const reset = (): void => { since = 99; update(0, 0); };
  const dispose = (): void => {
    ctx.physics.radialListeners?.delete(alarm);
    birds.dispose();
    sheets.dispose();
    for (const m of [birds, flag, sheets, ...devils]) { m.geometry.dispose(); m.material.dispose(); }
    wheel.dispose();
    vane.dispose();
    root.removeFromParent();
  };
  reset();
  return { root, update, reset, dispose };
}
