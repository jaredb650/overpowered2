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
/** The left screen hangs over the line of the biggest arm guns. The right desk stands on its pedestal, where the owner wants it. */
const MONITOR_Y = -4, DESK_Y = -188;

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
  private readonly needle = new THREE.Mesh(new THREE.BoxGeometry(2.4, 38, 2).translate(0, 19, 0), new THREE.MeshBasicMaterial({ color: '#ff962c' }));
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
    b.plate(0, -14, -32, 666, 106, 45, IRON, 6);
    b.plate(0, 0, -8, 646, 64, 15, PLATE, 4);
    b.screen('keys', 0, 0, 6, 3);
    for (const s of [-1, 1]) {
      for (const y of [-22, 22]) b.bolt(s * 316, y, 1, 2.5);
      b.box(46, 15, 30, RUBBER, { at: [s * 332, 8, -38] });
    }
    const controls = this.controls;
    b.mount(controls);
    controls.position.set(0, -414, -DEPTH + 4);
    controls.scale.setScalar(.92);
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

  /** The left screen: one small hooded casting on two arms, clamped to the pillar over the arm gun, its loom behind it. */
  private monitor(s: number): THREE.Group {
    const group = new THREE.Group();
    const b = new Casting(this.glass, this.metal);
    b.plate(s * 4, 0, -30, 222, 238, 40, RUBBER, 8);
    b.plate(0, -2, -10, 216, 232, 20, PLATE, 5);
    b.screen('arms', 0, -3, 5, 4);
    b.plate(0, 113, 2, 220, 11, 40, IRON, 3);
    b.box(196, 1.6, 2, STEEL, { at: [0, 117, 22] });
    for (let i = 0; i < 6; i++) b.box(8, 3.4, 2, BRASS, { at: [s * (28 + i * 12), 112, 23], rot: [0, 0, -.26] });
    for (const k of [-1, 1]) {
      b.bolt(k * 103, -110, 2, 3);
      b.plate(k * 107, -4, 6, 8, 172, 20, IRON);
      b.plate(s * 92, k * 72, -48, 76, 26, 34, IRON, 4);
      b.cyl(9, 9, 34, 12, STEEL, { at: [s * 118, k * 72, -34] });
      b.cable(s * (62 + k * 16), -116, -30, s * (96 + k * 14), -190, -34, 5, k > 0 ? '#674534' : RUBBER);
    }
    for (let i = 0; i < 7; i++) b.box(5, 6, 6, RUBBER, { at: [-s * (92 - i * 8), 107, 6], rot: [0, 0, -.21] });
    b.mount(group);
    return group;
  }

  /** The right one is the cab's heavy desk: the armour screen under its fuel strip, with a real dial and its knobs beside them. */
  private desk(s: number): THREE.Group {
    const group = new THREE.Group();
    const b = new Casting(this.glass, this.metal);
    const x = s * 56, dial = -s * 122;
    // The display casting has a separate sun hood, a raised gauge barrel and an armoured cable loom.
    b.plate(0, -24, -46, 390, 290, 65, RUBBER, 9);
    b.plate(0, -10, -19, 382, 234, 34, PLATE, 6);
    b.plate(x, -12, -5, 253, 160, 19, IRON, 4);
    b.screen('hull', x, -12, 7);
    b.screen('fuel', x, 82, 4, 3);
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
    b.screen('speed', dial, 15, 45, 0);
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
    this.needle.position.set(dial, 15, 49);
    group.add(this.needle);
    return group;
  }

  private console(s: number) {
    const group = s < 0 ? this.monitor(s) : this.desk(s), pillar = new THREE.Group();
    const p = new Casting(this.glass, this.metal);
    p.plate(s * 70, 0, -62, 94, 730, 87, IRON, 6);
    for (let i = 0; i < 3; i++) {
      const a = s * (5 + i * 18);
      // The left screen hangs where the right pillar has its gauge.
      p.cable(a, s < 0 ? 130 : 75, -17, a + s * 151, 390, s < 0 ? 180 : 235, 7, i === 1 ? '#674534' : RUBBER);
      p.cable(a, -247, -9, a + s * 18, s < 0 ? -140 : -73, s < 0 ? 60 : 118, 7, RUBBER);
    }
    if (s > 0) {
      for (const k of [-1, 1]) {
        p.plate(s * 15, 105 * k, -16, 80, 18, 36, PLATE);
        p.bolt(-s * 11, 105 * k, 4);
        p.cyl(10, 10, 14, 10, STEEL, { at: [-s * 27, k * 146, -24] });
        p.cyl(6, 6, 91, 10, PLATE, { at: [-s * 27, k * 119, -24] });
      }
      p.plate(0, 0, -16, 118, 160, 42, IRON, 5);
      p.screen('drive', 0, 0, 8);
      for (const k of [-1, 1]) p.bolt(-50, 65 * k, 6, 3);
    }
    // Keep the piston ends captive. Two curved wire runs disappear behind the upper
    // canopy and a striped service collar sits on each return line.
    for (const k of s < 0 ? [1] : [-1, 1]) {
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
    return { group, pillar, s };
  }

  private position(side: typeof this.port, edge: number, ratio: number, opening: number): void {
    const { s, group, pillar } = side, wide = Math.max(0, edge - 720);
    if (s < 0) {
      // Swings in on its arms from behind the pillar. A narrow window takes less off so small a screen than off its width.
      const k = Math.max(.9, ratio);
      group.position.set(s * (edge - 124 * k - wide * .08 + opening * 190), MONITOR_Y - opening * 30, -DEPTH);
      group.rotation.set(-.05, -s * (.27 + opening * .7), s * .02, 'YXZ');
      group.scale.setScalar(k * .91);
    } else {
      group.position.set(s * (edge - 239 * ratio - wide * .08), DESK_Y - opening * 92, -DEPTH);
      group.rotation.set(-.23 + opening * .26, -s * .31, s * .035, 'YXZ');
      group.scale.setScalar(ratio * .95);
    }
    pillar.position.set(s * (edge - 87 * ratio - wide * .05 + opening * 103), 22, -DEPTH);
    pillar.rotation.y = -s * (.41 + opening * .48);
    pillar.scale.setScalar(ratio * .95);
  }

  update(camera: THREE.PerspectiveCamera, seat: GunnerSeat, h: FrameHullHud, hint: string, pressed: number, dt: number, jolt = 0): void {
    this.glass.jolt.value = jolt;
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
    this.controls.scale.x = ratio * .92;
    this.starter.scale.x = ratio;
    this.starter.visible = t < 1;
    this.starter.position.set(0, -272 - 220 * lift * lift, -DEPTH - 37);
    this.starter.rotation.x = -.18 + lift * .55;
    for (let i = 0; i < CIRCUITS.length; i++) {
      this.levers[i]!.rotation.x = .67 - 1.34 * clamp((t - CIRCUITS[i]!.at + .033) / .046);
    }
    const test = t >= .66 ? 0 : Math.sin(Math.PI * clamp((t - .18) / .48));
    this.needle.rotation.z = 2.25 - 4.5 * Math.max(test, clamp((h.speed ?? 0) / 40));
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
