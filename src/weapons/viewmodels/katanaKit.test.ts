/**
 * The katana in an execution scene's hands (katanaKit.ts on execution.ts), plan rows H1, H2, H4, H5, H6:
 * the pose lands where asked in all four grips, both palms sit on their sockets with easy wrists, the blade can be cut
 * short and given back, the ribbon dies when it should, and a blade sliding along `sheathLine` never leaves the sheath's wall.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Arm } from './arms';
import { ExecHands, palmOf } from './execution';
import { bladeArc, bladePose, guardFrame, poseKatana, sheathLine, type KatanaGrip } from './katanaKit';
import { Kit } from './kit/kit';
import type { VmMaterials } from './kit/materials';
import { SAYA, sayaSize } from './models/saya';
import { KATANA, keptByClip, swordDef } from './models/sword';
import { SHOULDER_L, SHOULDER_R } from './rig';

/** rig.ts's elbow poles (not exported there). */
const POLE_R = new THREE.Vector3(0.75, -0.7, 0.1);
const POLE_L = new THREE.Vector3(-0.55, -0.85, 0.1);

let kit: Kit;
let hands: ExecHands;

beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
    }),
  });
  const material = new THREE.MeshStandardMaterial();
  kit = new Kit({
    hard: material, glass: material, decal: material,
    decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials);
  hands = new ExecHands(kit, new Arm(kit, 1), new Arm(kit, -1), SHOULDER_R, SHOULDER_L, POLE_R, POLE_L);
});

afterAll(() => vi.unstubAllGlobals());

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const deg = (r: number) => THREE.MathUtils.radToDeg(r);

/** A socket's frame in view space after the solve (the prop's root is in the hands' root, which is at the origin). */
function socketWorld(id: 'katana' | 'sheath', name: string): { p: THREE.Vector3; q: THREE.Quaternion } {
  const s = hands.prop(id).sockets[name]!;
  s.updateWorldMatrix(true, false);
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  s.matrixWorld.decompose(p, q, new THREE.Vector3());
  return { p, q };
}

function show(): void {
  hands.own(true);
  hands.setProp('katana', 'R', true);
}

/** The wrist's bend, degrees, as executions/index.ts `wristBend` reads it from the arm's bones after the solve. */
function wristBend(side: 'L' | 'R'): number {
  const arm = hands.arm(side);
  const fore = arm.bones[1]!;
  const hand = arm.bones[3]!;
  const f = new THREE.Vector3().subVectors(hand.position, fore.position).normalize().applyQuaternion(hand.quaternion.clone().invert());
  return deg(Math.max(Math.abs(Math.atan2(-f.y, -f.z)), Math.abs(Math.atan2(-f.x, -f.z))));
}

/** Six poses spread over the plan's fixed sheet: a 100 degree two-handed cut, high right to low left. */
const ARC = { pivot: V(0.02, -0.42, -0.2), normal: V(0, 0.45, 1).normalize(), radius: 0.42, a0: THREE.MathUtils.degToRad(60), a1: THREE.MathUtils.degToRad(160) };

describe('poseKatana (H1)', () => {
  const poses: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [
    [V(0.04, -0.06, -0.5), V(-0.12, 0.6, -1), V(0, -1, -0.5)],
    [V(0.1, -0.02, -0.46), V(0.05, -1, -0.3), V(0, 0, 1)],
    [V(-0.12, -0.2, -0.4), V(-1, 0.1, -0.4), V(0.2, -1, 0.1)],
    [V(0.2, 0.05, -0.35), V(0.3, 0.8, -0.5), V(1, -0.3, 0.6)],
  ];
  for (const grip of ['two', 'one', 'reverse', 'reversePommel'] as KatanaGrip[]) {
    it(`puts the guard within 1 mm, the blade within 0.5 degree and the edge within 1 degree: ${grip}`, () => {
      for (const [guard, dir, edge] of poses) {
        show();
        poseKatana(hands, guard, dir, edge, grip);
        hands.solve(0);
        const g = socketWorld('katana', 'guard');
        expect(g.p.distanceTo(guard)).toBeLessThan(0.001);
        // The blade from the guard to the point, not just the socket's axis.
        const tip = socketWorld('katana', 'tip').p.sub(g.p).normalize();
        expect(deg(tip.angleTo(dir.clone().normalize()))).toBeLessThan(0.5);
        const want = edge.clone().addScaledVector(dir.clone().normalize(), -edge.dot(dir.clone().normalize())).normalize();
        const got = V(0, -1, 0).applyQuaternion(g.q);
        expect(deg(got.angleTo(want))).toBeLessThan(1);
        expect(hands.propSocket('katana')).toMatch(grip.startsWith('reverse') ? /^gripRrev$/ : /^gripR(turn)?$/);
      }
    });
  }

  it('reverse: the blade leaves the little-finger side of the fist, the left palm flat on the pommel', () => {
    show();
    poseKatana(hands, V(0.1, -0.02, -0.46), V(0.05, -1, -0.3), V(0, 0, 1), 'reversePommel');
    hands.solve(0);
    // The hand's +X runs toward the little finger: on the reverse grip it points down the blade.
    const pinky = V(1, 0, 0).applyQuaternion(hands.R.quaternion);
    const blade = V(0, 0, -1).applyQuaternion(socketWorld('katana', 'guard').q);
    expect(pinky.dot(blade)).toBeGreaterThan(0.99);
    // Forward grip: the other way, the thumb side toward the blade.
    poseKatana(hands, V(0.1, -0.02, -0.46), V(0.05, -1, -0.3), V(0, 0, 1), 'one');
    expect(V(1, 0, 0).applyQuaternion(hands.R.quaternion).dot(blade)).toBeLessThan(-0.99);
    // The left palm faces down the blade from the pommel's end, within 3 mm of the end face.
    poseKatana(hands, V(0.1, -0.02, -0.46), V(0.05, -1, -0.3), V(0, 0, 1), 'reversePommel');
    hands.solve(0);
    const palm = palmOf(hands.L.position, hands.L.quaternion, new THREE.Vector3());
    const facing = V(0, -1, 0).applyQuaternion(hands.L.quaternion);
    expect(facing.dot(blade)).toBeGreaterThan(0.99);
    const model = hands.prop('katana');
    const end = V(0, 0, KATANA.pommelEnd).applyMatrix4(model.root.matrixWorld);
    expect(palm.distanceTo(end)).toBeLessThan(0.0035);
  });
});

/**
 * The six still poses of the plan's fixed pictures (E2 notes): `two`, `one`, `reverse`, `reversePommel`, `one` clipped at
 * 0.40 m, and seated in the sheath held edge up. The same numbers drive tools/out's still script.
 */
const STILLS: { name: string; guard: THREE.Vector3; dir: THREE.Vector3; edge: THREE.Vector3; grip: KatanaGrip; sheath?: true }[] = [
  { name: 'two', guard: V(0.1, -0.01, -0.46), dir: V(0.18, 0.57, -0.8), edge: V(-0.74, -0.45, -0.49), grip: 'two' },
  { name: 'one', guard: V(-0.13, -0.15, -0.48), dir: V(0.71, 0.6, -0.35), edge: V(-0.65, 0.38, -0.66), grip: 'one' },
  { name: 'reverse', guard: V(0.13, -0.09, -0.49), dir: V(-0.84, -0.53, -0.12), edge: V(0.48, -0.83, 0.28), grip: 'reverse' },
  { name: 'reversePommel', guard: V(0.04, -0.24, -0.42), dir: V(0.22, -0.84, -0.49), edge: V(0.97, 0.21, 0.08), grip: 'reversePommel' },
  { name: 'clip', guard: V(-0.13, -0.15, -0.48), dir: V(0.71, 0.6, -0.35), edge: V(-0.65, 0.38, -0.66), grip: 'one' },
  { name: 'sheath', guard: V(0.18, 0.08, -0.4), dir: V(-0.92, -0.09, -0.37), edge: V(-0.02, 0.98, -0.18), grip: 'one', sheath: true },
];

describe('two hands (H2)', () => {
  it('a hand on a socket has its palm on it within 2 mm, and every wrist bends 25 degrees or less in the six still poses', () => {
    const bp = bladePose();
    const q = new THREE.Quaternion();
    const bends: string[] = [];
    let worst = 0;
    for (const s of STILLS) {
      show();
      const on: [('L' | 'R'), 'katana' | 'sheath', string][] = [];
      if (s.sheath) {
        hands.setProp('sheath', 'L', true, 'mouth');
        guardFrame(s.dir, s.edge, q);
        hands.placeProp('sheath', 'line', s.guard, q);
        hands.L.shown = true;
        const lp = new THREE.Vector3();
        const lq = new THREE.Quaternion();
        hands.gripTarget('sheath', 'line', lp, lq);
        sheathLine(bp, lp, lq, 0);
        poseKatana(hands, bp.guard, bp.dir, bp.edge, s.grip);
        on.push(['L', 'sheath', 'mouth']);
      } else {
        poseKatana(hands, s.guard, s.dir, s.edge, s.grip);
        if (s.grip === 'two') on.push(['L', 'katana', leftSocket()]);
        if (s.grip === 'reversePommel') on.push(['L', 'katana', 'pommelL']);
      }
      on.unshift(['R', 'katana', hands.propSocket('katana')]);
      hands.solve(0);
      for (const [side, id, socket] of on) {
        const w = socketWorld(id, socket);
        const hand = hands.arm(side).bones[3]!;
        const palm = palmOf(hand.position, hand.quaternion, new THREE.Vector3());
        expect(palm.distanceTo(palmOf(w.p, w.q, new THREE.Vector3()))).toBeLessThan(0.002);
        const b = wristBend(side);
        worst = Math.max(worst, b);
        bends.push(`${s.name} ${side} ${b.toFixed(1)}`);
      }
    }
    if (process.env.E2_LOG) console.log(bends.join(', '));
    expect(worst, bends.join(', ')).toBeLessThanOrEqual(25);
  });
});

/** The left hand's socket on a two-handed katana: the one its wrist target sits on (before a solve). */
function leftSocket(): string {
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  for (const name of ['gripL', 'gripLturn']) {
    hands.gripTarget('katana', name, p, q);
    if (p.distanceTo(hands.L.position) < 1e-6 && Math.abs(q.dot(hands.L.quaternion)) > 1 - 1e-9) return name;
  }
  return 'none';
}

/** Both wrists' bends after posing and solving; `turn` fixes the hold (undefined: poseKatana picks). */
function bendsFor(guard: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: KatanaGrip, turn?: { R?: boolean; L?: boolean }): { R: number; L: number } {
  show();
  hands.L.shown = false;
  poseKatana(hands, guard, dir, edge, grip, turn);
  hands.solve(0);
  return { R: wristBend('R'), L: grip === 'two' ? wristBend('L') : 0 };
}

describe('the turned holds (gripRturn, gripLturn)', () => {
  // A rising cut: the blade straight out in front, the edge up and to the left (the left wrist on gripL bends 161 degrees).
  const RISE = { guard: V(-0.01, -0.11, -0.44), dir: V(0.2, -0.08, -0.98), edge: V(-0.63, 0.75, -0.19) };
  // A downward flick: the blade out to the front right, the edge down and right (the right wrist on gripR bends 171).
  const FLICK = { guard: V(0.06, -0.17, -0.41), dir: V(0.6, 0.01, -0.8), edge: V(0.63, -0.62, 0.47) };

  it('a two-handed edge-up blade: the left hand takes it turned and both wrists stay under 30 degrees', () => {
    const plain = bendsFor(RISE.guard, RISE.dir, RISE.edge, 'two', { R: false, L: false });
    const auto = bendsFor(RISE.guard, RISE.dir, RISE.edge, 'two');
    expect(leftSocket()).toBe('gripLturn');
    if (process.env.E2_LOG) console.log(`rise two: gripL ${plain.L.toFixed(1)} -> ${leftSocket()} ${auto.L.toFixed(1)}, right ${hands.propSocket('katana')} ${auto.R.toFixed(1)}`);
    expect(plain.L).toBeGreaterThan(150);
    expect(auto.L).toBeLessThan(30);
    expect(auto.R).toBeLessThan(30);
  });

  it('a one-handed edge-down blade: the right hand takes it turned and its wrist stays under 30 degrees', () => {
    const plain = bendsFor(FLICK.guard, FLICK.dir, FLICK.edge, 'one', { R: false });
    const auto = bendsFor(FLICK.guard, FLICK.dir, FLICK.edge, 'one');
    expect(hands.propSocket('katana')).toBe('gripRturn');
    if (process.env.E2_LOG) console.log(`flick one: gripR ${plain.R.toFixed(1)} -> gripRturn ${auto.R.toFixed(1)}`);
    expect(plain.R).toBeGreaterThan(150);
    expect(auto.R).toBeLessThan(30);
  });

  it('the turned socket sits on the hilt as the plain one does, half a turn round its line', () => {
    const model = hands.prop('katana');
    for (const [a, b] of [['gripR', 'gripRturn'], ['gripL', 'gripLturn']] as const) {
      const sa = model.sockets[a]!;
      const sb = model.sockets[b]!;
      const half = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), Math.PI);
      expect(sb.position.distanceTo(sa.position.clone().applyQuaternion(half))).toBeLessThan(1e-9);
      expect(Math.abs(sb.quaternion.dot(half.clone().multiply(sa.quaternion)))).toBeGreaterThan(1 - 1e-9);
    }
  });

  it('over a spread of blade poses the pick is never much worse than the other hold, and fixes the worst ones', () => {
    let seed = 7;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    const worse: string[] = [];
    let fixed = 0;
    let worstAuto = 0;
    let worstPlain = 0;
    for (let i = 0; i < 300; i++) {
      const guard = V(0.12 * r(), -0.12 + 0.12 * r(), -0.45 + 0.06 * r());
      const dir = V(r(), r(), -0.6 + 0.5 * r());
      const edge = V(r(), r(), r());
      for (const grip of ['one', 'two'] as const) {
        const auto = bendsFor(guard, dir, edge, grip);
        const got = Math.max(auto.R, auto.L);
        let best = Infinity;
        let plainB = 0;
        for (const R of [false, true]) {
          for (const L of grip === 'two' ? [false, true] : [false]) {
            const b = bendsFor(guard, dir, edge, grip, { R, L });
            const m = Math.max(b.R, b.L);
            best = Math.min(best, m);
            if (!R && !L) plainB = m;
          }
        }
        if (got > best + 15) worse.push(`${grip} ${i}: ${got.toFixed(0)} vs ${best.toFixed(0)}`);
        if (plainB > 90 && got < 60) fixed++;
        worstAuto = Math.max(worstAuto, got);
        worstPlain = Math.max(worstPlain, plainB);
      }
    }
    if (process.env.E2_LOG) console.log(`sweep: worst plain ${worstPlain.toFixed(0)}, worst auto ${worstAuto.toFixed(0)}, fixed ${fixed}, worse ${worse.length}: ${worse.slice(0, 8).join('; ')}`);
    expect(worse, worse.join('; ')).toHaveLength(0);
    expect(fixed).toBeGreaterThan(0);
  });
});

describe('bladeArc', () => {
  it('keeps the guard on the circle, the blade in the plane and the edge leading, either way round', () => {
    const bp = bladePose();
    const n = ARC.normal;
    for (const [a0, a1] of [[ARC.a0, ARC.a1], [ARC.a1, ARC.a0]] as const) {
      let last: THREE.Vector3 | null = null;
      for (let i = 0; i <= 20; i++) {
        bladeArc(bp, ARC.pivot, n, ARC.radius, a0, a1, i / 20);
        expect(bp.guard.distanceTo(ARC.pivot)).toBeCloseTo(ARC.radius, 9);
        expect(Math.abs(bp.dir.dot(n))).toBeLessThan(1e-9);
        expect(Math.abs(bp.edge.dot(n))).toBeLessThan(1e-9);
        const tip = bp.guard.clone().addScaledVector(bp.dir, KATANA.bladeLen);
        if (last) expect(deg(tip.clone().sub(last).normalize().angleTo(bp.edge))).toBeLessThan(5);
        last = tip;
      }
      // 100 degrees from end to end.
      bladeArc(bp, ARC.pivot, n, ARC.radius, a0, a1, 0);
      const d0 = bp.dir.clone();
      bladeArc(bp, ARC.pivot, n, ARC.radius, a0, a1, 1);
      expect(deg(d0.angleTo(bp.dir))).toBeCloseTo(100, 6);
    }
  });
});

/** Every vertex of a model's meshes in view space, with the mesh it came from. */
function vertices(root: THREE.Object3D, keep: (m: THREE.Mesh) => boolean = () => true): THREE.Vector3[] {
  root.updateWorldMatrix(true, true);
  const out: THREE.Vector3[] = [];
  root.traverseVisible(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !keep(m)) return;
    const pos = m.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
  });
  return out;
}

describe('clipBlade (H4)', () => {
  for (const energy of [false, true]) {
    it(`draws nothing further than the asked length from the guard, and all of it again on null: ${energy ? 'energy' : 'steel'}`, () => {
      show();
      hands.setKatana({ energy });
      poseKatana(hands, V(0.04, -0.06, -0.5), V(-0.12, 0.6, -1), V(0, -1, -0.5), 'two');
      for (const x of [0.4, 0.15, 0.7]) {
        hands.clipBlade(x);
        hands.solve(0);
        const g = socketWorld('katana', 'guard');
        const guard = g.p;
        const dir = V(0, 0, -1).applyQuaternion(g.q);
        const plane = hands.katana.clipPlane;
        let cut = 0;
        for (const v of vertices(hands.prop('katana').root)) {
          // Along the blade from the guard (the hilt behind it is never cut).
          if (keptByClip(plane, v)) {
            if (v.clone().sub(guard).dot(dir) > 0) expect(v.distanceTo(guard)).toBeLessThan(x + 0.002);
          } else cut++;
        }
        expect(cut).toBeGreaterThan(100);
      }
      hands.clipBlade(null);
      hands.solve(0);
      const plane = hands.katana.clipPlane;
      for (const v of vertices(hands.prop('katana').root)) expect(keptByClip(plane, v)).toBe(true);
      hands.setKatana({ energy: false });
    });
  }

  it('every surface of the prop is cut by the plane in its shader; the player sword keeps the shared gun surface', () => {
    const mats = new Set<THREE.Material>();
    hands.prop('katana').root.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.isMesh) mats.add(m.material as THREE.Material);
    });
    expect(mats.size).toBeGreaterThan(2);
    for (const m of mats) {
      let vert: string;
      let frag: string;
      if ((m as THREE.ShaderMaterial).isShaderMaterial) {
        vert = (m as THREE.ShaderMaterial).vertexShader;
        frag = (m as THREE.ShaderMaterial).fragmentShader;
      } else {
        const lib = m.type === 'MeshBasicMaterial' ? THREE.ShaderLib.basic : THREE.ShaderLib.physical;
        const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
        m.onBeforeCompile(shader as never, null as never);
        vert = shader.vertexShader;
        frag = shader.fragmentShader;
        expect(shader.uniforms.uExecClip?.value).toBe(hands.katana.clipPlane);
      }
      expect(vert).toContain('vExecW =');
      expect(frag).toContain('uExecClip) < 0.0) discard;');
      expect(m).not.toBe(kit.mats.hard);
    }
    // The player's own Tachi: the shared gun surface, untouched.
    const player = swordDef(kit).model;
    player.root.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.material !== kit.mats.hard) expect((m.material as THREE.Material).name).not.toBe('vm-hard-exec');
    });
    let shared = 0;
    player.root.traverse(o => { if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material === kit.mats.hard) shared++; });
    expect(shared).toBeGreaterThan(0);
  });
});

describe('beam and blood', () => {
  it('beam(0) hides the light, beam(1) is the whole blade; blood is steel only and 0 cleans it', () => {
    show();
    hands.setKatana({ energy: true });
    poseKatana(hands, V(0.04, -0.06, -0.5), V(-0.12, 0.6, -1), V(0, -1, -0.5), 'one');
    const beam = hands.prop('katana').parts.beam!;
    hands.beam(0);
    hands.solve(0);
    expect(beam.visible).toBe(false);
    expect(hands.prop('katana').parts.steel!.visible).toBe(false);
    hands.beam(1);
    hands.solve(0);
    expect(beam.visible).toBe(true);
    expect(beam.scale.z).toBe(1);
    // The energy blade draws no blood.
    hands.bladeBlood(1);
    const blood = () => {
      const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
      let m: THREE.Material | null = null;
      hands.prop('katana').root.traverse(o => { if ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material).name === 'vm-hard-exec') m = (o as THREE.Mesh).material as THREE.Material; });
      m!.onBeforeCompile(shader as never, null as never);
      return shader.uniforms.uExecBlood!.value as number;
    };
    expect(blood()).toBe(0);
    hands.setKatana({ energy: false });
    hands.solve(0);
    expect(hands.prop('katana').parts.steel!.visible).toBe(true);
    expect(beam.visible).toBe(false);
    hands.bladeBlood(0.7);
    expect(blood()).toBeCloseTo(0.7, 9);
    hands.bladeBlood(0);
    expect(blood()).toBe(0);
    // A new scene starts clean, whole and steel.
    hands.bladeBlood(1);
    hands.clipBlade(0.3);
    hands.setKatana({ energy: true });
    hands.own(true);
    expect(blood()).toBe(0);
    expect(hands.katana.energy).toBe(false);
    expect(hands.katana.clipPlane.toArray()).toEqual([0, 0, 0, 1]);
  });
});

describe('the ribbon (H5)', () => {
  for (const [energy, life] of [[false, 0.18], [true, 0.24]] as const) {
    it(`is drawn while the blade moves and gone ${life} s after it stops: ${energy ? 'energy' : 'steel'}`, () => {
      show();
      hands.setKatana({ energy });
      hands.trail(true);
      const camera = new THREE.PerspectiveCamera();
      camera.updateMatrixWorld();
      const trail = hands.katana.trail;
      // Drawn: any point of the laid ribbon still bright enough to see.
      const drawn = () => {
        const fade = trail.geometry.getAttribute('aFade');
        const n = trail.geometry.drawRange.count / 6 + 1;
        let lit = 0;
        for (let i = 0; i < n * 2 && i < fade.count; i++) if (fade.getX(i) > 0.01) lit++;
        return trail.geometry.drawRange.count > 0 ? lit : 0;
      };
      const bp = bladePose();
      let t = 0;
      const frame = (u: number) => {
        bladeArc(bp, ARC.pivot, ARC.normal, ARC.radius, ARC.a0, ARC.a1, u);
        poseKatana(hands, bp.guard, bp.dir, bp.edge, 'two');
        hands.solve(t);
        // The renderer brings world matrices up to date before it draws; so does this.
        hands.root.updateMatrixWorld(true);
        trail.onBeforeRender(null as never, null as never, camera, null as never, null as never, null as never);
        t += 1 / 120;
      };
      // A 0.1 s cut, then the blade stands still.
      for (let i = 0; i <= 12; i++) frame(i / 12);
      expect(drawn()).toBeGreaterThan(0);
      const stop = t;
      while (t < stop + life - 0.02) frame(1);
      expect(drawn()).toBeGreaterThan(0);
      while (t < stop + life + 0.01) frame(1);
      expect(drawn()).toBe(0);
      // Off: nothing new is laid.
      hands.trail(false);
      for (let i = 0; i <= 12; i++) frame(i / 12);
      expect(drawn()).toBe(0);
      hands.setKatana({ energy: false });
    });
  }
});

describe('the sheath (H6)', () => {
  /** A point in the sheath's own space: its distance from the mouth along the curve and its place in the section. */
  function inSheath(p: THREE.Vector3): { w: number; x: number; y: number } {
    const R = KATANA.bow;
    const rootZ = KATANA.rootZ - KATANA.guardZ;
    // The centre line is the circle about (0, R, rootZ) in the YZ plane.
    const dy = p.y - R;
    const dz = p.z - rootZ;
    const ang = Math.atan2(-dz, -dy);
    return { w: R * ang - SAYA.mouth, x: p.x, y: R - Math.hypot(dy, dz) };
  }

  it('is 0.90 m along its curve with a section of 3.6 by 2.4 cm', () => {
    hands.prop('sheath').root.visible = true;
    const verts = vertices(hands.prop('sheath').root);
    hands.prop('sheath').root.updateWorldMatrix(true, true);
    const inv = hands.prop('sheath').root.matrixWorld.clone().invert();
    let w0 = Infinity;
    let w1 = -Infinity;
    for (const v of verts) {
      const s = inSheath(v.clone().applyMatrix4(inv));
      w0 = Math.min(w0, s.w);
      w1 = Math.max(w1, s.w);
    }
    expect(w1 - w0).toBeGreaterThan(0.899);
    expect(w1 - w0).toBeLessThan(0.906);
    const [a, b] = sayaSize(0.4);
    expect(2 * a).toBeCloseTo(0.024, 6);
    expect(2 * b).toBeCloseTo(0.036, 6);
  });

  it('seats the katana to the guard, and the blade never passes through its wall as it is drawn along sheathLine', () => {
    hands.own(true);
    hands.setProp('katana', 'R', true);
    hands.setProp('sheath', 'L', true, 'mouth');
    hands.L.position.set(0.1, -0.2, -0.4);
    hands.L.quaternion.setFromEuler(new THREE.Euler(0.3, 1.2, 0.2));
    hands.L.shown = true;
    const lp = new THREE.Vector3();
    const lq = new THREE.Quaternion();
    hands.gripTarget('sheath', 'line', lp, lq);
    const bp = bladePose();
    const sheath = hands.prop('sheath');
    let checked = 0;
    let worst = Infinity;
    for (let drawn = 0; drawn <= 0.9; drawn += 0.025) {
      sheathLine(bp, lp, lq, drawn);
      poseKatana(hands, bp.guard, bp.dir, bp.edge, 'one');
      hands.solve(0);
      if (drawn === 0) {
        const g = socketWorld('katana', 'guard');
        const l = socketWorld('sheath', 'line');
        expect(g.p.distanceTo(l.p)).toBeLessThan(0.001);
        expect(deg(g.q.angleTo(l.q))).toBeLessThan(0.5);
      }
      sheath.root.updateWorldMatrix(true, true);
      const inv = sheath.root.matrixWorld.clone().invert();
      for (const v of vertices(hands.prop('katana').parts.steel!)) {
        const s = inSheath(v.clone().applyMatrix4(inv));
        if (s.w < 0 || s.w > SAYA.length) continue;
        const [a, b] = sayaSize(s.w);
        // Inside the outer wall less half a millimetre, by the section's own shape.
        const k = Math.abs(s.x / (a - 0.0005)) ** SAYA.n + Math.abs(s.y / (b - 0.0005)) ** SAYA.n;
        worst = Math.min(worst, 1 - k);
        expect(k).toBeLessThan(1);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(10000);
    expect(worst).toBeGreaterThan(0);
  });
});
