import * as THREE from 'three';

/** A fired jacket with a recessed lead base, crimp groove and six shallow rifling marks.
 * Forward is +Z. The nose and heel are 37 mm either side of the model origin. */
export function makeRound() {
  const group = new THREE.Group();
  const profile = [
    [0.007, -0.0358], [0.0075, -0.037], [0.0105, -0.037], [0.011, -0.0367],
    [0.0129, -0.0305], [0.013, -0.03], [0.013, -0.022], [0.0124, -0.0216],
    [0.0124, -0.019], [0.013, -0.0186], [0.013, -0.005], [0.0129, -0.002],
    [0.0124, 0.004], [0.0114, 0.010], [0.0099, 0.016], [0.0079, 0.022],
    [0.0054, 0.028], [0.002, 0.0355], [0.001, 0.037], [0, 0.037],
  ];
  const shell = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 96);
  const p = shell.getAttribute('position');
  const colors = [];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const roll = Math.atan2(p.getX(i), p.getZ(i)) + 13 * y;
    const score = y > -0.031 && y < -0.003 ? Math.max(0, Math.cos(6 * roll)) ** 9 : 0;
    const shade = y >= -0.0217 && y <= -0.0189 ? 0.32 : 1 - 0.49 * score;
    colors.push(shade, shade, shade);
    const depth = 1 - 0.028 * score;
    p.setXYZ(i, p.getX(i) * depth, y, p.getZ(i) * depth);
  }
  shell.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  shell.computeVertexNormals();
  const body = new THREE.Mesh(shell, new THREE.MeshStandardMaterial({
    color: 0xffa361, metalness: 0.32, roughness: 0.36, vertexColors: true,
  }));
  body.rotation.x = Math.PI / 2;
  const base = new THREE.Mesh(new THREE.CircleGeometry(0.0071, 32),
    new THREE.MeshStandardMaterial({ color: 0x544e49, metalness: 0.32, roughness: 0.52 }));
  base.rotation.y = Math.PI;
  base.position.z = -0.0358;
  group.add(body, base);
  return group;
}

/** A camera-facing strip in the local flight axis. The two edges curl independently
 * as condensation spreads. Normal alpha blending keeps it grey even against darkness.
 * Replay time drives the turbulence while the world's particle clock is stopped. */
export function vapor(clock: THREE.IUniform<number>, fade: THREE.IUniform<number>, size: number, opacity: number) {
  const length = size * 0.52;
  const strip = new THREE.PlaneGeometry(0.097 * size, length, 1, 24);
  strip.translate(0, length / 2, 0).rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    uniforms: { clock, fade, opacity: { value: opacity } },
    vertexShader: /* glsl */ `
      varying vec3 coords;
      void main() {
        mat4 mv = modelViewMatrix;
        float seed = 0.;
        #ifdef USE_INSTANCING
          mv *= instanceMatrix;
          seed = float(gl_InstanceID) * 13.17;
        #endif
        vec3 axis = mv[2].xyz;
        vec3 side = cross(axis, mv[3].xyz);
        side /= max(length(side), 0.00001);
        float width = 0.18 + 0.82 * sqrt(uv.y);
        vec3 v = mv[3].xyz + axis * position.z + side * position.x * width;
        gl_Position = projectionMatrix * vec4(v, 1.);
        coords = vec3(uv.x * 2. - 1., uv.y, seed);
      }`,
    fragmentShader: /* glsl */ `
      uniform float clock, fade, opacity;
      varying vec3 coords;
      float hash(vec2 p) {
        vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973));
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.-2.*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), f.x),
                   mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
      }
      void main() {
        float x = coords.x, t = coords.y;
        vec2 p = vec2(t * 17. - clock * 7., x * 2.5 + coords.z);
        float eddy = noise(p + clock * 0.8);
        float fine = noise(p * 3.1 + eddy * 1.7);
        float curl = (eddy - 0.5) * 0.66 + (fine - 0.5) * 0.26;
        float d = x + curl * (0.58 + t);
        float rim = abs(d) - (0.37 - 0.23 * t);
        float mist = exp(-5. * d*d) * (0.37 + 0.48 * fine);
        float wisp = exp(-68. * rim*rim) * (0.26 + 0.41 * eddy);
        float a = (mist + wisp) * smoothstep(0., 0.012, t) * (1. - smoothstep(.02, 1., t));
        a *= (1. - smoothstep(.66, 1., abs(x))) * smoothstep(t * .72, .85, fine * .38 + eddy * .62);
        gl_FragColor = vec4(vec3(.68, .75, .81), a * opacity * fade);
      }`,
  });
  const mesh = new THREE.Mesh(strip, material);
  mesh.name = 'bullet.vapor';
  return mesh;
}
