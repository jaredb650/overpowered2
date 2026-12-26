import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp } from '../core/math';
import { ModelBuilder } from '../progression/modelkit';
import type { GunnerSeat } from '../vehicles/seat';
import { CIRCUITS } from './ignition';
import { GLASS, InstrumentGlass } from './instrumentGlass';
import { ALONG_Z, prism } from './models/shared';
import type { FrameHullHud } from './parts';

const RUBBER = '#0c1014', IRON = '#283036', STEEL = '#697578', PLATE = '#424b50', BRASS = '#c58d35';
const DEPTH = 812;
/** How far the two consoles and the gauge pillars ride above the sill: the radio log takes the strip under the left one. */
const LIFT = 146, PILLAR_LIFT = 40;

// Fixed task lighting in the cab, with a cool skylight and warm reflected instrument light.
// Vertex colours carry the paint, and the local grain stays on the casting while it moves.
function metal(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexColors: true,
    uniforms: { spill: { value: 0 } },
    vertexShader: `
      varying vec3 n, eye, paint, p;
      void main() {
        vec4 v = modelViewMatrix * vec4(position,1.);
        n = normalMatrix * normal;
        eye = -v.xyz;
        paint = color;
        p = position;
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: `
      uniform float spill;
      varying vec3 n, eye, paint, p;
      void main() {
        vec3 N = normalize(n), V = normalize(eye);
        vec3 L = normalize(vec3(-.45,.85,.2));
        float light = max(0.,dot(N,L));
        float rim = pow(1.-abs(dot(N,V)),3.);
        float glint = pow(max(0.,dot(N,normalize(V+L))),18.);
        float grain = fract(sin(dot(floor(p*1.3),vec3(9.12,33.37,5.09)))*1554.19);
        vec3 base = paint * (.38 + light * 1.1 + max(0.,-N.y)*vec3(.28,.38,.32));
        vec3 rgb = base*(.84+.3*grain) + (.075*rim + .165*glint)*vec3(.82,.93,1.);
        // A strip across the window lights raised edges, with a softer return off the cab.
        if (spill > 0.) {
          vec3 q = eye / eye.z;
          vec3 ray = q + vec3(-clamp(q.x,-.65,.65), .02, -.88);
          vec3 dir = normalize(ray);
          float facing = max(0., dot(N, dir));
          float spec = pow(max(0., dot(N, normalize(dir+V))), 14.);
          vec3 reflection = (.055 + paint*1.8) * facing + .38*spec + .04*rim;
          rgb += vec3(.24,1.,.87) * reflection * spill / (.42 + dot(ray,ray)*2.);
        }
        gl_FragColor = vec4(rgb,1.);
      }`,
  });
}

/** Merge a whole rigid assembly, including all circular fixings, into one metal and one glass draw. */
class Casting extends ModelBuilder {
  private panes: THREE.BufferGeometry[] = [];

  constructor(private readonly glass: InstrumentGlass, private readonly metal: THREE.Material) {
    super(true);
  }

  plate(x: number, y: number, z: number, w: number, h: number, d: number, color = PLATE, bevel = 2): void {
    const u = w / 2 - bevel, v = h / 2 - bevel, k = Math.min(u, v, 6);
    this.solid(prism([[-u + k, -v], [u - k, -v], [u, -v + k], [u, v - k], [u - k, v],
      [-u + k, v], [-u, v - k], [-u, -v + k]], d, bevel), color, { at: [x, y, z] });
  }

  bolt(x: number, y: number, z: number, r = 4): void {
    this.cyl(r + 1, r + 1, 2, 10, RUBBER, { at: [x, y, z], rot: ALONG_Z });
    this.cyl(r, r, 4, 6, STEEL, { at: [x, y, z + 2], rot: ALONG_Z });
    this.box(r * 1.5, 1.3, 1, IRON, { at: [x, y, z + 4], rot: [0, 0, Math.sin(x + y)] });
  }

  cable(x: number, y: number, z: number, endX: number, endY: number, bend: number, radius: number, color: string): void {
    const curve = new THREE.CubicBezierCurve3(new THREE.Vector3(x, y, z), new THREE.Vector3(x, y + bend, z - 4),
      new THREE.Vector3(endX, endY - bend * .45, z - 17), new THREE.Vector3(endX, endY, z - 14));
    this.solid(new THREE.TubeGeometry(curve, 14, radius, 7), color);
    this.cyl(radius * 1.55, radius * 1.5, 16, 8, STEEL, { at: [x, y + 4, z] });
    this.cyl(radius * 1.4, radius * 1.4, 5, 8, IRON, { at: [x, y + 13, z] });
  }

  screen(region: keyof typeof GLASS, x: number, y: number, z: number, lip = 5): void {
    const rect = GLASS[region], w = rect[2], h = rect[3];
    this.panes.push(this.glass.face(rect).translate(x, y, z));
    if (!lip) return;
    this.plate(x, y, z - 5, w + lip * 3, h + lip * 3, 9, RUBBER, 1);
    for (const s of [-1, 1]) {
      this.box(w + lip * 2, lip, lip + 3, IRON, { at: [x, y + s * (h + lip) / 2, z + 1] });
      this.box(lip, h, lip + 3, IRON, { at: [x + s * (w + lip) / 2, y, z + 1] });
      this.box(w, 1.2, 1.2, s < 0 ? STEEL : RUBBER, { at: [x, y + s * (h / 2 + .5), z + lip / 2 + 2] });
    }
  }

  mount(parent: THREE.Object3D): void {
    parent.add(new THREE.Mesh(this.solidGeometry()!, this.metal));
    if (this.panes.length) parent.add(new THREE.Mesh(mergeGeometries(this.panes), this.glass.material));
  }
}

/** The instrument rack lives in the weapon pass. Its projection is independent of world zoom.
 * Positions are in millimetres for a 900 mm high windshield at the reference depth. */
export class FrameInstruments {
  readonly root = new THREE.Group();
  private readonly glass = new InstrumentGlass();
  private readonly metal = metal();
  private readonly base = new THREE.Group();
  private readonly port = this.console(-1);
  private readonly starboard = this.console(1);
  private readonly controls = new THREE.Group();
  private readonly starter = new THREE.Group();
  private readonly levers: THREE.Group[] = [];
  private clock = 0;
  private sway = 0;
  private nod = 0;
  private lastYaw = 0;
  private lastPitch = 0;

  constructor(scene: THREE.Scene) {
    this.root.name = 'frame.instruments';
    this.root.visible = false;
    this.root.add(this.base);
    this.base.add(this.starter);
    const b = new Casting(this.glass, this.metal);
    b.plate(0, -21, -32, 514, 162, 55, IRON, 7);
    b.plate(0, 0, -8, 490, 93, 15, PLATE, 4);
    b.screen('keys', 0, 0, 6);
    for (const s of [-1, 1]) {
      for (const y of [-31, 31]) b.bolt(s * 240, y, 1, 3);
      b.box(60, 21, 36, RUBBER, { at: [s * 258, 16, -38] });
    }
    const controls = this.controls;
    b.mount(controls);
    controls.position.set(0, -402, -DEPTH + 4);
    controls.rotation.x = -.24;
    this.base.add(controls);

    const rack = new Casting(this.glass, this.metal);
    rack.plate(0, -26, -30, 414, 210, 52, IRON, 7);
    rack.plate(0, -18, -8, 388, 178, 16, PLATE, 4);
    rack.screen('boot', 0, 37, 5);
    rack.screen('switches', 0, -6, 5, 2);
    for (const s of [-1, 1]) {
      rack.bolt(s * 185, 58, 1);
      rack.bolt(s * 185, -66, 1);
      for (let i = 0; i < 6; i++) rack.box(6, 14, 2, BRASS, { at: [s * 164, -30 - i * 9, 3], rot: [0, 0, -.68] });
    }
    for (let i = 0; i < CIRCUITS.length; i++) {
      const x = (i - 2) * 68;
      rack.cyl(21, 22, 7, 10, RUBBER, { at: [x, -47, 4], rot: ALONG_Z });
      rack.cyl(17, 19, 9, 6, STEEL, { at: [x, -47, 9], rot: ALONG_Z });
      rack.cyl(12, 12, 10, 12, RUBBER, { at: [x, -47, 12], rot: ALONG_Z });
      const lever = new THREE.Group(), arm = new Casting(this.glass, this.metal);
      arm.cyl(5, 6, 32, 10, STEEL, { at: [0, 0, 15], rot: ALONG_Z });
      arm.cyl(8, 7, 13, 12, i === 0 ? '#a2341c' : '#b0b3a3', { at: [0, 0, 32], rot: ALONG_Z });
      arm.mount(lever);
      lever.position.set(x, -47, 13);
      this.starter.add(lever);
      this.levers.push(lever);
    }
    rack.mount(this.starter);
    scene.add(this.root);
  }

  private console(s: number) {
    const group = new THREE.Group(), pillar = new THREE.Group();
    const b = new Casting(this.glass, this.metal);
    const x = s * 56, dial = -s * 122;
    // The display casting has a separate sun hood, a raised gauge barrel and an armoured cable loom.
    b.plate(0, -24, -46, 390, 290, 65, RUBBER, 9);
    b.plate(0, -10, -19, 382, 234, 34, PLATE, 6);
    b.plate(x, -12, -5, 253, 160, 19, IRON, 4);
    b.screen(s < 0 ? 'arms' : 'hull', x, -12, 7);
    b.screen(s < 0 ? 'leftStrip' : 'rightStrip', x, 82, 4, 3);
    for (const k of [-1, 1]) {
      b.bolt(x + k * 118, 59, 7, 3);
      b.bolt(x + k * 118, -83, 7, 3);
      b.bolt(x + k * 117, 82, 1);
      b.cable(x + k * 90, 108, -34, x + k * 115, 117, 49, 6, RUBBER);
      b.plate(k * 183, -8, 9, 13, 184, 28, IRON);
    }
    b.plate(-s * 6, 110, 2, 368, 13, 57, IRON);
    b.box(328, 2, 3, STEEL, { at: [0, 114, 30] });
    for (let i = 0; i < 9; i++) b.box(9, 4, 2, BRASS, { at: [s * (46 + i * 14), 109, 31], rot: [0, 0, -.26] });
    b.cyl(63, 66, 36, 32, IRON, { at: [dial, 15, 15], rot: ALONG_Z });
    b.cyl(57, 60, 9, 40, STEEL, { at: [dial, 15, 36], rot: ALONG_Z });
    b.cyl(55, 56, 7, 40, RUBBER, { at: [dial, 15, 41], rot: ALONG_Z });
    b.screen(s < 0 ? 'heat' : 'speed', dial, 15, 45, 0);
    b.solid(new THREE.TorusGeometry(51, 4.5, 7, 40), IRON, { at: [dial, 15, 48] });
    b.cyl(7, 8, 6, 12, STEEL, { at: [dial, 15, 52], rot: ALONG_Z });
    for (const k of [-1, 1]) {
      b.bolt(dial + k * 42, 64, 22);
      b.cyl(18, 21, 18, 12, RUBBER, { at: [dial + k * 25, -71, 14], rot: ALONG_Z });
      b.cyl(14, 14, 19, 16, PLATE, { at: [dial + k * 25, -71, 26], rot: ALONG_Z });
      b.box(3, 11, 2, '#d4c8a3', { at: [dial + k * 25, -65, 36], rot: [0, 0, k * .32] });
    }
    for (let i = 0; i < 11; i++) b.box(5, 12, 6, RUBBER, { at: [dial + 8 * (i - 5), 92, 2], rot: [0, 0, -.21] });
    // The pedestal under the raised console, down past the bottom of the window.
    b.plate(x * .5, -236, -64, 300, 176, 44, IRON, 7);
    b.plate(x * .5, -168, -44, 336, 24, 40, PLATE, 4);
    for (const k of [-1, 1]) {
      b.cyl(11, 11, 190, 12, STEEL, { at: [x * .5 + k * 121, -240, -30] });
      b.cyl(16, 16, 52, 12, RUBBER, { at: [x * .5 + k * 121, -196, -30] });
      b.bolt(x * .5 + k * 156, -168, -22);
      b.cable(x * .5 + k * 40, -176, -30, x * .5 + k * 66, -330, -60, 7, k > 0 ? '#674534' : RUBBER);
    }
    for (let i = 0; i < 6; i++) b.box(150, 5, 5, PLATE, { at: [x * .5, -196 - i * 13, -40] });
    b.mount(group);
    const needle = new THREE.Mesh(new THREE.BoxGeometry(2.4, 38, 2).translate(0, 19, 0), new THREE.MeshBasicMaterial({ color: '#ff962c' }));
    needle.position.set(dial, 15, 49);
    group.add(needle);

    const p = new Casting(this.glass, this.metal);
    p.plate(s * 70, 0, -62, 94, 730, 87, IRON, 6);
    for (let i = 0; i < 3; i++) {
      const a = s * (5 + i * 18);
      p.cable(a, 75, -17, a + s * 151, 390, 235, 7, i === 1 ? '#674534' : RUBBER);
      p.cable(a, -247, -9, a + s * 18, -73, 118, 7, RUBBER);
    }
    for (const k of [-1, 1]) {
      p.plate(s * 15, 105 * k, -16, 80, 18, 36, PLATE);
      p.bolt(-s * 11, 105 * k, 4);
      p.cyl(10, 10, 14, 10, STEEL, { at: [-s * 27, k * 146, -24] });
      p.cyl(6, 6, 91, 10, PLATE, { at: [-s * 27, k * 119, -24] });
    }
    if (s < 0) {
      for (const k of [-1, 1]) {
        p.plate(0, 40 * k, -19, 138, 77, 46, IRON, 4);
        p.screen(k > 0 ? 'left' : 'right', 0, 40 * k, 7);
        p.bolt(61, 40 * k, 6);
      }
    } else {
      p.plate(0, 0, -16, 118, 160, 42, IRON, 5);
      p.screen('drive', 0, 0, 8);
      for (const k of [-1, 1]) p.bolt(-50, 65 * k, 6, 3);
    }
    // Keep the piston ends captive. Two curved wire runs disappear behind the upper
    // canopy and a striped service collar sits on each return line.
    for (const k of [-1, 1]) {
      p.plate(14 * s, k * 160, -26, 105, 18, 29, IRON, 2);
      p.bolt(-s * 25, k * 160, -10, 4);
      for (let i = 0; i < 4; i++) p.box(6, 12, 2, BRASS, { at: [s * (5 + i * 12), k * 160, -10], rot: [0, 0, -.45] });
    }
    p.plate(s * 3, 218, -30, 45, 114, 32, IRON);
    for (let i = 0; i < 8; i++) p.box(31, 5, 9, PLATE, { at: [s * 3, 182 + i * 10, -12] });
    for (let i = 0; i < 3; i++) {
      const x = (i * 14 - 7) * s;
      p.cable(x, 270, -11, x - s * 119, 620 + i * 7, 302, 5, i === 1 ? PLATE : RUBBER);
      p.cable(s * (13 + 14 * i), -255, -23, x, -159, 57, 5, IRON);
    }
    p.plate(-s * 64, 401, -35, 137, 52, 49, IRON, 5);
    for (const k of [-1, 1]) p.bolt(-s * 64 + k * 52, 401, -9);
    p.screen(s < 0 ? 'bus' : 'optic', -s * 64, 401, -6, 3);
    p.mount(pillar);
    this.base.add(group, pillar);
    return { group, pillar, needle, s };
  }

  private position(side: typeof this.port, edge: number, ratio: number, opening: number): void {
    const { s, group, pillar } = side;
    group.position.set(s * (edge - 239 * ratio - Math.max(0, edge - 720) * .08), LIFT - 334 - opening * 92, -DEPTH);
    group.rotation.set(-.23 + opening * .26, -s * .31, s * .035, 'YXZ');
    group.scale.setScalar(ratio * .95);
    pillar.position.set(s * (edge - 87 * ratio - Math.max(0, edge - 720) * .05 + opening * 103), PILLAR_LIFT - 18, -DEPTH);
    pillar.rotation.y = -s * (.41 + opening * .48);
    pillar.scale.setScalar(ratio * .95);
  }

  update(camera: THREE.PerspectiveCamera, seat: GunnerSeat, h: FrameHullHud, hint: string, pressed: number, dt: number): void {
    const t = h.boot;
    this.metal.uniforms.spill!.value = h.spill ?? 0;
    if (!this.root.visible || t === 0) {
      this.lastYaw = seat.yaw;
      this.lastPitch = seat.pitch;
      this.nod = this.sway = 0;
    }
    this.root.visible = true;
    this.root.position.copy(camera.position);
    this.root.quaternion.copy(camera.quaternion);
    this.root.scale.setScalar(Math.tan(camera.fov * Math.PI / 360) / 450);
    const edge = 450 * camera.aspect, ratio = Math.min(1, camera.aspect / 1.6);
    // The starboard pressure circuit wakes first. Ease out against the physical stops.
    const right = 1 - clamp(t / .26), left = 1 - clamp((t - .06) / .29);
    this.position(this.port, edge, ratio, left * left);
    this.position(this.starboard, edge, ratio, right * right);
    const lift = clamp((t - .87) / .13);
    this.controls.scale.x = ratio;
    this.starter.scale.x = ratio;
    this.starter.visible = t < 1;
    this.starter.position.set(0, -272 - 220 * lift * lift, -DEPTH - 37);
    this.starter.rotation.x = -.18 + lift * .55;
    for (let i = 0; i < CIRCUITS.length; i++) {
      this.levers[i]!.rotation.x = .67 - 1.34 * clamp((t - CIRCUITS[i]!.at + .033) / .046);
    }
    const test = t >= .66 ? 0 : Math.sin(Math.PI * clamp((t - .18) / .48));
    this.port.needle.rotation.z = 2.25 - 4.5 * Math.max(test, seat.heat);
    this.starboard.needle.rotation.z = 2.25 - 4.5 * Math.max(test, clamp((h.speed ?? 0) / 40));
    // Small inertial offsets in the cab only. Weapon aim and target markers stay on the world camera.
    this.clock += dt;
    const spring = 1 - Math.exp(-dt * 11);
    this.sway += (clamp((seat.yaw - this.lastYaw) * 10, -1, 1) - this.sway) * spring;
    this.nod += (clamp((seat.pitch - this.lastPitch) * 10, -1, 1) - this.nod) * spring;
    this.lastYaw = seat.yaw;
    this.lastPitch = seat.pitch;
    const bank = h.cabBank ?? 0;
    const rumble = Math.sin(this.clock * 51) * seat.spin;
    this.base.position.set(9 * this.sway + bank * 24, -9 * this.nod + rumble + 28 * (h.cabHeave ?? 0), 0);
    this.base.rotation.z = this.sway * .012 + bank * .055;
    this.glass.update(seat, h, hint, pressed, dt);
  }
}
