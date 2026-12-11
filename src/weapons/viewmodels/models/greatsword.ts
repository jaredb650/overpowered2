/**
 * The Scottish Highland Claymore: a massive two-handed greatsword (~1.56 m overall).
 * Broad double-edged diamond-section forged steel blade (1.14 m) with darkened central fuller, bright honed bevels,
 * forged ricasso with riveted central langets, iconic forward-sloping V-shaped crossguard terminating in pierced
 * four-ring quatrefoil finials, ribbed oxblood leather two-handed grip with central waist riser, and a heavy
 * faceted wheel pommel with brass collar rings and peen nut.
 *
 * Model space: blade runs along -Z, primary cutting edges along -Y and +Y, flat faces along ±X, origin mid-hilt.
 */
import * as THREE from 'three';
import { clamp, lerp } from '../../../core/math';
import type { ViewDef } from '../def';
import { rivet } from '../kit/details';
import { F } from '../kit/finishes';
import { Kit } from '../kit/kit';
import { Kind, type Finish, type Mesher } from '../kit/mesher';
import { Model } from '../kit/model';
import { circle, ngon, poly, type V2 } from '../kit/shapes';
import { HANDS } from '../poses';
import { bindClaymoreSmear, CLAYMORE_GEO, CLAYMORE_REST, claymoreClip, resetClaymoreClip } from './greatswordClip';
import { bladeTrail, PROP_TRAIL, propHard, type KatanaProp, type PropUniforms, type TrailSource } from './sword';
import { SwordSmear } from './swordSmear';

const GUARD_Z = CLAYMORE_GEO.guardZ;
const BLADE_ROOT_Z = CLAYMORE_GEO.bladeRootZ;
const BLADE_LEN = CLAYMORE_GEO.bladeLen;
const TIP_START = 0.94;
const FULLER_START = 0.085;
const FULLER_END = 0.74;
const POMMEL_Z = 0.205;

/** Honed forged high-carbon steel for the wide double-edged bevels (catches blood spatter and blade sheen). */
const BLADE_STEEL: Finish = { color: 0xbac0c8, rough: 0.19, metal: 1, wear: 1, heat: 1, kind: Kind.blade };
/** Darker hammer-forged brushed steel inside the central fuller and along the ricasso. */
const FULLER_STEEL: Finish = { color: 0x676d75, rough: 0.36, metal: 1, wear: 0.45, heat: 1, kind: Kind.brushed };
/** Darkened forged iron for the Highland crossguard, langets, and pommel body. */
const FORGED_IRON: Finish = { color: 0x2f333a, rough: 0.40, metal: 0.92, wear: 0.55 };
/** Aged weathered oxblood leather for the two-handed grip wrap. */
const HIGHLAND_LEATHER: Finish = { color: 0x3b1d15, rough: 0.64, metal: 0, wear: 0.14, kind: Kind.leather };

/** Symmetrical half-width (Y) of the broad double-edged blade at `s` metres from the ricasso root. */
function halfWidth(s: number): number {
  const base = lerp(0.0365, 0.0255, clamp(s / TIP_START));
  if (s <= TIP_START) return base;
  const t = clamp((s - TIP_START) / (BLADE_LEN - TIP_START));
  // Smooth Gothic/Highland spatulate point converging cleanly to a razor tip.
  return base * Math.sqrt(Math.max(0, 1 - t * t));
}

/** Spine ridge half-thickness (X) along the blade. */
function ridgeThick(s: number): number {
  const base = lerp(0.0068, 0.0036, clamp(s / TIP_START));
  if (s <= TIP_START) return base;
  const t = clamp((s - TIP_START) / (BLADE_LEN - TIP_START));
  return base * Math.max(0, 1 - t * t);
}

/** Fuller depth (0..1) along the central channel from FULLER_START to FULLER_END. */
function fullerMask(s: number): number {
  if (s <= FULLER_START || s >= FULLER_END) return 0;
  const lead = clamp((s - FULLER_START) / 0.04);
  const tail = clamp((FULLER_END - s) / 0.09);
  return Math.sin(lead * Math.PI * 0.5) * Math.sin(tail * Math.PI * 0.5);
}

/** Broad, straight, double-edged diamond-section greatsword blade with central fuller on both faces. */
function blade(m: Mesher): void {
  const nv = 58;
  const at = (v: number) => (v * v * 0.14 + v * 0.86) * BLADE_LEN;
  // Half-width of the central fuller channel as a fraction of the blade's local half-width.
  const fullerShare = (s: number) => lerp(0.28, 0.22, clamp(s / FULLER_END));

  for (const side of [-1, 1] as const) {
    // Central fuller trough (darker brushed steel between -fullerEdge and +fullerEdge).
    // dP/du is +Y and dP/dv is -Z, so (dP/du × dP/dv) points -X; flip when side > 0 so both faces point outward.
    m.use(FULLER_STEEL);
    m.surface(6, nv, (u, v, o) => {
      const s = at(v);
      const hw = halfWidth(s);
      const fy = hw * fullerShare(s);
      const y = lerp(-fy, fy, u);
      const groove = fullerMask(s) * Math.sin(u * Math.PI) ** 1.6 * 0.44;
      const x = side * ridgeThick(s) * (1 - groove);
      o.set(x, y, BLADE_ROOT_Z - s);
    }, { flip: side > 0, edge: () => 0.1 });

    // Lower (-Y) and upper (+Y) honed bevels sweeping from the raised fuller ridge out to razor-sharp cutting edges.
    m.use(BLADE_STEEL);
    for (const edgeSign of [-1, 1] as const) {
      m.surface(5, nv, (u, v, o) => {
        const s = at(v);
        const hw = halfWidth(s);
        const y0 = edgeSign * hw * fullerShare(s);
        const y1 = edgeSign * hw;
        const y = lerp(y0, y1, u);
        // Subtle hollow-ground diamond bevel taper to a sharp cutting edge (0 at u=1).
        const x = side * ridgeThick(s) * Math.pow(Math.max(0, 1 - u), 1.18);
        o.set(x, y, BLADE_ROOT_Z - s);
      }, {
        // Flip winding so normals always point outward along `side` (+X or -X).
        flip: side * edgeSign > 0,
        edge: u => 0.25 + 0.75 * u,
      });
    }
  }

  // Subtle forged ricasso collar plate at the very base of the blade.
  m.use(FORGED_IRON);
  m.at([0, 0, BLADE_ROOT_Z - 0.012], null, () => {
    m.front(oval(0.0115, 0.041, 20), 0.024, { bevel: 0.0018, smooth: 40 });
  });
}

/** Iconic Scottish Highland V-shaped forward-sloping crossguard with central langets and pierced quatrefoil finials. */
function guard(m: Mesher): void {
  // 1. Central forged quillon block (chunky faceted cross-piece).
  m.use(FORGED_IRON);
  m.at([0, 0, GUARD_Z], null, () => {
    m.side(
      poly([
        [-0.020, -0.052],
        [0.018, -0.048],
        [0.022, -0.024],
        [0.022, 0.024],
        [0.018, 0.048],
        [-0.020, 0.052],
        [-0.028, 0.032],
        [-0.028, -0.032],
      ], 0.004),
      0.034,
      { bevel: 0.0032, smooth: 36 },
    );
  });

  // Brass inlay collar rings hugging the front and back of the cross-block.
  m.use(F.brass);
  m.at([0, 0, GUARD_Z + 0.021], null, () => m.front(oval(0.021, 0.030, 24), 0.005, { bevel: 0.0009, smooth: 45 }));
  m.at([0, 0, GUARD_Z - 0.024], null, () => m.front(oval(0.014, 0.044, 24), 0.005, { bevel: 0.0009, smooth: 45 }));

  // 2. Riveted central langets extending forward down both flat faces of the ricasso (classic Highland detail).
  for (const side of [-1, 1] as const) {
    m.use(FORGED_IRON);
    m.at([side * 0.0095, 0, 0], null, () => {
      m.side(
        poly([
          [GUARD_Z - 0.008, -0.015],
          [GUARD_Z - 0.072, -0.011],
          [GUARD_Z - 0.112, 0],
          [GUARD_Z - 0.072, 0.011],
          [GUARD_Z - 0.008, 0.015],
        ], 0.002),
        0.006,
        { bevel: 0.0014, smooth: 35 },
      );
    });
    // Brass boss rivet anchoring each langet.
    m.at([side * 0.0128, 0, GUARD_Z - 0.056], [0, side > 0 ? Math.PI / 2 : -Math.PI / 2, 0], () => rivet(m, 0.0034, F.brass));
  }

  // 3. Forward-sloping V-shaped quillon arms + pierced 4-ring quatrefoil finials on BOTH +Y and -Y sides.
  for (const dir of [-1, 1] as const) {
    const yStart = dir * 0.042;
    const zStart = GUARD_Z - 0.004;
    const yEnd = dir * 0.185;
    const zEnd = GUARD_Z - 0.108;

    // Tapered forged quillon arm (authored in (z, y) side view, extruded in X).
    m.use(FORGED_IRON);
    m.side(
      poly([
        [zStart + 0.015, yStart - dir * 0.007],
        [zStart - 0.016, yStart + dir * 0.009],
        [zEnd - 0.0095, yEnd + dir * 0.006],
        [zEnd + 0.0105, yEnd - dir * 0.006],
      ], 0.0028),
      0.020,
      { bevel: 0.0032, smooth: 36 },
    );

    // Decorative forged steel rib running down the spine of each arm.
    m.use(F.steel);
    m.side(
      poly([
        [zStart + 0.004, yStart],
        [zStart - 0.004, yStart + dir * 0.004],
        [zEnd - 0.003, yEnd + dir * 0.002],
        [zEnd + 0.003, yEnd - dir * 0.002],
      ], 0.0012),
      0.020,
      { bevel: 0.0016, smooth: 36 },
    );

    // Quatrefoil finial: 4 pierced clover rings clustered cleanly at the tip of the quillon arm.
    const qz = zEnd - 0.014;
    const qy = yEnd + dir * 0.018;
    const ringOff = 0.0135;
    const offsets: readonly [number, number][] = [
      [qz + ringOff, qy],
      [qz - ringOff, qy],
      [qz, qy + ringOff],
      [qz, qy - ringOff],
    ];
    m.use(FORGED_IRON);
    for (const [oz, oy] of offsets) {
      m.side(circle(oz, oy, 0.0125, 18), 0.011, {
        bevel: 0.0018,
        holes: [circle(oz, oy, 0.0062, 14)],
        smooth: 45,
      });
    }
    // Central brass rivet pin locking the 4 quatrefoil rings together.
    m.use(F.brass);
    m.side(circle(qz, qy, 0.0068, 14), 0.0145, { bevel: 0.0014, smooth: 45 });
  }
}

/** Long two-handed ribbed oxblood leather grip with central waist riser, steel ferrules, and heavy wheel pommel. */
function hilt(m: Mesher): void {
  const zs = GUARD_Z + 0.024;
  const ze = POMMEL_Z - 0.020;
  const len = ze - zs;
  const mid = (zs + ze) * 0.5;

  // Tapered oval leather grip core (narrower toward the pommel for natural two-handed control).
  m.use(HIGHLAND_LEATHER);
  m.surface(24, 28, (u, v, o) => {
    const ang = u * Math.PI * 2;
    const z = lerp(zs, ze, v);
    // Gentle swell in the upper right-hand zone, waist riser at center, flare near pommel.
    const waist = Math.exp(-(((v - 0.52) / 0.055) ** 2)) * 0.0026;
    const rib = Math.sin(v * Math.PI * 18) * 0.00055;
    const rx = lerp(0.0168, 0.0146, v) + waist + rib;
    const ry = lerp(0.0218, 0.0182, v) + waist + rib;
    o.set(Math.cos(ang) * rx, Math.sin(ang) * ry, z);
  }, { wrapU: true });

  // Spiral leather cord wrap bands across both hand zones.
  m.use({ color: 0x26120c, rough: 0.72, metal: 0, wear: 0.08, kind: Kind.leather });
  const wraps = 11;
  for (let i = 0; i < wraps; i++) {
    const t = (i + 0.5) / wraps;
    if (Math.abs(t - 0.52) < 0.055) continue; // leave central brass-ringed waist riser crisp
    const z = lerp(zs + 0.008, ze - 0.008, t);
    const rx = lerp(0.0174, 0.0152, t);
    const ry = lerp(0.0224, 0.0188, t);
    m.at([0, 0, z], [0.06, 0, 0], () => m.front(oval(rx, ry, 20), 0.0065, { bevel: 0.0014, smooth: 45 }));
  }

  // Central waist riser steel & brass rings dividing right-hand and left-hand grips.
  const zWaist = lerp(zs, ze, 0.52);
  m.use(FORGED_IRON);
  m.at([0, 0, zWaist], null, () => m.front(oval(0.0186, 0.0236, 24), 0.011, { bevel: 0.0022, smooth: 45 }));
  m.use(F.brass);
  m.at([0, 0, zWaist - 0.007], null, () => m.front(oval(0.0178, 0.0226, 24), 0.0026, { bevel: 0.0005, smooth: 45 }));
  m.at([0, 0, zWaist + 0.007], null, () => m.front(oval(0.0178, 0.0226, 24), 0.0026, { bevel: 0.0005, smooth: 45 }));

  // Lower ferrule seating the grip into the pommel.
  m.use(FORGED_IRON);
  m.at([0, 0, ze + 0.006], null, () => m.front(oval(0.0172, 0.0206, 24), 0.016, { bevel: 0.0022, smooth: 45 }));
  m.use(F.brass);
  m.at([0, 0, ze - 0.003], null, () => m.front(oval(0.0165, 0.0198, 24), 0.0038, { bevel: 0.0007, smooth: 45 }));

  // Heavy counterweighting Scottish wheel/pear pommel (faceted wheel disc + turned neck + brass boss + peen nut).
  m.use(FORGED_IRON);
  m.at([0, 0, POMMEL_Z + 0.022], null, () => {
    // Broad circular wheel disc in the Y-Z plane (extruded along X) so it reads boldly from both first-person and profile views.
    m.side(circle(0, 0, 0.032, 24), 0.024, { bevel: 0.0065, smooth: 42 });
  });
  // Raised octagonal central boss on both faces of the wheel pommel.
  m.use(F.steel);
  m.at([0, 0, POMMEL_Z + 0.022], null, () => {
    m.side(ngon(0, 0, 0.0165, 8, Math.PI / 8), 0.029, { bevel: 0.0026, smooth: 32 });
  });
  m.use(F.brass);
  m.at([0, 0, POMMEL_Z + 0.022], null, () => {
    m.side(circle(0, 0, 0.0095, 16), 0.0315, { bevel: 0.0014, smooth: 45 });
  });
  // Turned peen block at the very tail of the pommel.
  m.use(F.steelDark);
  m.at([0, 0, POMMEL_Z + 0.056], null, () => {
    m.lathe(
      [
        [0, 0.012, 0],
        [0.0085, 0.010, 0.001],
        [0.0125, 0.002, 0.0015],
        [0.0105, -0.006, 0.001],
        [0, -0.006, 0],
      ],
      12,
    );
  });

  // Unused local kept clean for layout symmetry
  void len;
  void mid;
}

function oval(a: number, b: number, n = 24): V2[] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2;
    out.push([Math.cos(ang) * a, Math.sin(ang) * b]);
  }
  return out;
}

function buildGreatsword(kit: Kit): Model {
  const m = kit.mesher();
  m.part('steel', [0, 0, 0], () => {
    blade(m);
    guard(m);
    hilt(m);
  });
  const model = new Model(m, kit.mats);
  const tipZ = BLADE_ROOT_Z - BLADE_LEN;
  model.socket('muzzle', [0, 0, tipZ]);
  model.socket('guard', [0, 0, GUARD_Z]);
  model.socket('tip', [0, 0, tipZ]);
  model.socket('mono', [0, 0, BLADE_ROOT_Z - (BLADE_LEN - 0.24)]);
  // Wide two-handed grip: right hand high beneath the crossguard, left hand down by the wheel pommel.
  model.hand('gripR', CLAYMORE_GEO.palmR, [0, 0, 1], [-0.32, -0.95, 0]);
  model.grasp('gripL', [0.0165, 0, 0.118], [-0.95, 0.32, 0], [0.32, 0.95, 0]);
  // Execution sockets matching sword.ts so katanaKit / ExecHands can drive the Claymore in executions.
  model.hand('gripRrev', CLAYMORE_GEO.palmR, [0, 0, -1], [0.32, 0.95, 0]);
  model.hand('gripRturn', [-0.0175, 0, -0.070], [0, 0, 1], [0.32, 0.95, 0]);
  model.grasp('gripLturn', [-0.0165, 0, 0.118], [0.95, -0.32, 0], [-0.32, -0.95, 0]);
  model.grasp('pommelL', [0, 0, POMMEL_Z + 0.062], [0, 0, -1], [0, -1, 0]);
  return model;
}

export const CLAYMORE = {
  guardZ: GUARD_Z,
  rootZ: BLADE_ROOT_Z,
  bladeLen: BLADE_LEN,
  pommelEnd: POMMEL_Z + 0.062,
} as const;

const _cp = new THREE.Vector3();
const _cn = new THREE.Vector3();
const _cq = new THREE.Quaternion();
const _cs = new THREE.Vector3();

/** A second Highland Claymore for execution scenes, with blade clipping, wet steel blood, and swing trail. */
export function claymoreProp(kit: Kit): KatanaProp {
  const model = buildGreatsword(kit);
  const u: PropUniforms = { uExecClip: { value: new THREE.Vector4(0, 0, 0, 1) }, uExecBlood: { value: 0 } };
  const src = kit.mats.hard;
  const hard = propHard(src, u, BLADE_ROOT_Z, BLADE_LEN, 'exec-clip-claymore');
  let srcVersion = src.version;
  model.root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && mesh.material === src) mesh.material = hard;
  });
  const steel = model.parts.steel!;
  const guardSocket = model.sockets.guard!;
  const clock = { t: 0 };
  const ts: TrailSource = {
    src: steel,
    root: new THREE.Vector3(0, 0, BLADE_ROOT_Z - 0.14),
    tip: new THREE.Vector3(0, 0, BLADE_ROOT_Z - BLADE_LEN * 0.97),
    life: PROP_TRAIL.lifeSteel,
    on: false,
    blood: 0,
  };
  const trail = bladeTrail(ts, clock, PROP_TRAIL.max, PROP_TRAIL.steel);
  trail.name = 'execClaymoreTrail';
  trail.visible = false;

  let clipAt: number | null = null;
  let lifeOverride: number | null = null;

  return {
    model,
    trail,
    get energy() { return false; },
    clipPlane: u.uExecClip.value,
    setEnergy() {
      // Claymore is forged steel only.
    },
    clip(metres) {
      clipAt = metres;
    },
    blood(amount) {
      const b = clamp(amount);
      u.uExecBlood.value = b;
      ts.blood = b;
    },
    beam() {
      // No energy beam on steel Claymore.
    },
    trailOn(on, life) {
      ts.on = on;
      lifeOverride = life ?? null;
      ts.life = lifeOverride ?? PROP_TRAIL.lifeSteel;
    },
    update(now) {
      clock.t = now;
      trail.visible = true;
      if (src.version !== srcVersion) {
        srcVersion = src.version;
        hard.needsUpdate = true;
      }
      const v = u.uExecClip.value;
      if (clipAt === null) {
        v.set(0, 0, 0, 1);
      } else {
        guardSocket.updateWorldMatrix(true, false);
        guardSocket.matrixWorld.decompose(_cp, _cq, _cs);
        _cn.set(0, 0, 1).applyQuaternion(_cq);
        _cp.addScaledVector(_cn, -clipAt * _cs.z);
        v.set(_cn.x, _cn.y, _cn.z, -_cn.dot(_cp));
      }
    },
    reset() {
      clipAt = null;
      lifeOverride = null;
      ts.on = false;
      ts.blood = 0;
      ts.life = PROP_TRAIL.lifeSteel;
      trail.visible = false;
      u.uExecBlood.value = 0;
      u.uExecClip.value.set(0, 0, 0, 1);
    },
  };
}

export function greatswordDef(kit: Kit): ViewDef {
  resetClaymoreClip();
  const model = buildGreatsword(kit);
  const clock = { t: 0 };
  const smear = new SwordSmear([
    {
      obj: model.parts.steel!,
      root: new THREE.Vector3(0, 0, BLADE_ROOT_Z - 0.12),
      tip: new THREE.Vector3(0, 0, BLADE_ROOT_Z - BLADE_LEN * 0.97),
    },
  ], clock, 'crescent');
  bindClaymoreSmear(model, smear, clock);
  return {
    id: 'greatsword',
    model,
    pos: [CLAYMORE_REST[0], CLAYMORE_REST[1], CLAYMORE_REST[2]],
    rot: [CLAYMORE_REST[3], CLAYMORE_REST[4], CLAYMORE_REST[5]],
    recoil: { back: 0, lift: 0, pitch: 0, yaw: 0, roll: 0, omega: 32, zeta: 0.78 },
    right: { socket: 'gripR', pose: HANDS.hilt },
    left: { socket: 'gripL', pose: HANDS.hilt },
    bladeTip: BLADE_ROOT_Z - BLADE_LEN,
    // Heavier hit-drag than katana so chopping through flesh/bone/armor has real physical bite.
    drag: { flesh: [0.26, 55], kill: [0.24, 70], hard: [0.18, 90] },
    animate: a => {
      if (!smear.group.parent && model.root.parent) model.root.parent.add(smear.group);
      claymoreClip(a, smear, clock);
    },
  };
}
