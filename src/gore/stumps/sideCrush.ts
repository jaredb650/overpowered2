/**
 * A head hit across the side with something heavy (the handshake's own torn-off arm): his left temple and cheek (+X) are
 * driven in 6 cm, the skull under them is broken into plates with the brain between, and the orbit has given way, so that
 * eye is out. The other eye is whole. Built once like the other punched faces (faceDent.ts) in the same unit-head space,
 * behind the soldier's own hood, which is caved in round the hole (faceShell.ts). The eye itself is a `FaceStrand`.
 */
import * as THREE from 'three';
import type { CharacterInstance } from '../../core/contracts';
import { FaceStrand } from '../faceMotion';
import { BRUISE, dyeHood, eyeGlobe, headGeoMeta, hoodAt, makeWarp } from './faceDent';
import { fitFaceShell, type ShellCut } from './faceShell';
import { neckColumn, scrap } from './head';
import type { StumpFit } from './index';
import { blob, clamp01, curve, fan, loft, noise, Paint, ring, Soup, sstep, tissue, tube } from './kit';
import { stumpMaterial, type StumpPatch } from './material';

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const _pt = new Paint();

/** The middle of the blow on the surface, the way it went in, and how deep. */
export const CRUSH_AT = v3(0.069, 0.104, 0.058);
export const CRUSH_IN = v3(-0.84, -0.06, -0.54).normalize();
export const CRUSH_DEPTH = 0.062;
/** The broken orbit the eye hangs from. */
export const CRUSH_SOCKET = v3(0.036, 0.1, 0.066);
const ALONG = new THREE.Vector3().crossVectors(CRUSH_IN, v3(0, 1, 0)).normalize();
const UP = new THREE.Vector3().crossVectors(ALONG, CRUSH_IN).normalize();
const _q = v3(0, 0, 0);

/** 0 in the middle of the crater, 1 at its rim: longer front to back, as an arm is. */
export function crushR(p: THREE.Vector3): number {
  _q.subVectors(p, CRUSH_AT);
  const through = _q.dot(CRUSH_IN);
  return Math.hypot(_q.dot(ALONG) / 0.07, _q.dot(UP) / 0.055) + sstep(0.055, 0.09, through) * 3;
}

/** Metres the surface at `p` is driven in; a little out, just past the rim, where the flesh went. */
export function crushAmount(p: THREE.Vector3): number {
  const r = crushR(p);
  if (r > 1.6) return 0;
  return CRUSH_DEPTH * (1 - sstep(0.16, 1.0, r)) - 0.004 * Math.exp(-(((r - 1.14) / 0.16) ** 2));
}

/** The jaw goes with the blow, off to the other side. */
const skew = (p: THREE.Vector3) => 0.013 * sstep(0.07, 0.02, p.y) * sstep(-0.034, -0.008, p.y) * sstep(0, 0.06, p.z);

function bend(p: THREE.Vector3): void {
  const d = crushAmount(p);
  p.x -= skew(p);
  p.addScaledVector(CRUSH_IN, d);
}

/** The hood is torn off the crater, and off the eyes, whose lens is broken. */
const blow: ShellCut = {
  bend,
  edge(p) {
    const n = 0.005 * noise(p.x * 80, p.y * 95, p.z * 80);
    const slit = p.z < 0.026 ? 1 : (Math.hypot((p.x + 0.004) / 0.074, (p.y - 0.106) / 0.031) - 1) * 0.045;
    // What stands off his face above the mask goes with the helmet: flattened, a sniper's lens is a white grin.
    const gear = Math.max(0.1 - p.z, 0.045 - p.y);
    return Math.min(slit, gear, (crushR(p) - 0.8) * 0.055) + n;
  },
};

/** The bent surface at (`u` forward to back, `v` up) from the middle of the blow, `lift` metres off it. */
function onWound(u: number, v: number, lift: number): THREE.Vector3 {
  const p = CRUSH_AT.clone().addScaledVector(ALONG, u).addScaledVector(UP, v);
  const y = Math.max(-0.95, Math.min(0.95, (p.y - 0.087) / 0.121)), l = Math.sqrt(1 - y * y) / Math.hypot(p.x, p.z);
  const d = v3(p.x * l, y, p.z * l);
  hoodAt(d, 0, p);
  p.addScaledVector(d, 0.0105 * (1 - sstep(0.02, 0.069, p.z) * sstep(0.17, 0.12, p.y)));
  bend(p);
  return p.addScaledVector(CRUSH_IN, -lift);
}

/** One piece of the skull's side, driven in: a corner list on the wound (`u`, `v` in shares of its rim), tipped by `tilt`. */
function plate(s: Soup, corners: readonly (readonly [number, number])[], tilt: readonly [number, number], seed: number): void {
  // The straight breaks between corners are not straight.
  const edge = corners.flatMap((c, i) => {
    const n = corners[(i + 1) % corners.length]!;
    return [0, 0.35, 0.7].map((t, k) => [c[0] + (n[0] - c[0]) * t + 0.05 * noise(seed, i * 2.7 + k, 0.3), c[1] + (n[1] - c[1]) * t + 0.05 * noise(i * 3.1 + k, seed, 1.9)] as const);
  });
  const cu = edge.reduce((m, e) => m + e[0], 0) / edge.length, cv = edge.reduce((m, e) => m + e[1], 0) / edge.length;
  const at = (u: number, v: number, h: number) => onWound(u * 0.07, v * 0.055, h + 0.0035 + (u - cu) * tilt[0] + (v - cv) * tilt[1]);
  const loop = (h: number, k: number) => edge.map(([u, v]) => at(cu + (u - cu) * k, cv + (v - cv) * k, h));
  const paint = (p: THREE.Vector3, out: Paint, i: number) => {
    // Wet and red, the bone showing where the blood has run off it.
    const n = noise(p.x * 75 + seed, p.y * 75, p.z * 75), fine = noise(p.x * 210, p.y * 210 + seed, p.z * 210);
    if (i === 0) return tissue.sponge(out, 0.4).blood(0.65, 0.4);
    if (i === 1) return tissue.sponge(out, 0.75).shade(0.8).stain(0.35);
    return tissue.bone(out, 0.8 + 0.2 * fine).shade(0.62 + 0.1 * n).stain(0.62 + 0.4 * n).blood(clamp01(0.22 + 0.5 * n), 0.25);
  };
  const ids = loft(s, [loop(-0.002, 0.96), loop(0.002, 1), loop(0.0032, 0.95), loop(0.0036, 0.5)], paint);
  fan(s, ids[3]!, at(cu, cv, 0.0036), paint(at(cu, cv, 0.0036), _pt, 3));
}

function crushSoup(): Soup {
  const s = new Soup();
  const skin = new THREE.Color(0x905b50);
  const raw: THREE.Vector3[] = [];
  // Under the hood, but out at the skin where the hood is gone.
  blob(s, 68, 52, (d, p) => {
    hoodAt(d, 0, p);
    const open = sstep(1.12, 0.86, crushR(p));
    p.addScaledVector(d, 0.0105 * open * (1 - sstep(0.02, 0.069, p.z) * sstep(0.17, 0.12, p.y)));
    raw.push(p.clone());
    const socket = p.z > 0.02 ? Math.hypot((p.x + 0.032) / 0.024, (p.y - 0.108) / 0.018) : 9;
    const orbit = p.z > 0.02 ? Math.hypot((p.x - 0.036) / 0.021, (p.y - 0.102) / 0.018) : 9;
    // Lumpy in the bottom: it is not a bowl, it is what is left.
    const lumps = 0.0035 * noise(p.x * 95, p.y * 95, p.z * 95) * sstep(1, 0.4, crushR(p));
    bend(p);
    p.addScaledVector(CRUSH_IN, lumps);
    p.z -= 0.012 * sstep(1.2, 0, socket) + 0.02 * sstep(1.1, 0.2, orbit);
  }, (p, out, i) => {
    const o = raw[i]!, r = crushR(o), n = noise(o.x * 140, o.y * 130, o.z * 90);
    const orbit = o.z > 0.02 ? sstep(1.2, 0.55, Math.hypot((o.x - 0.036) / 0.021, (o.y - 0.102) / 0.018)) : 0;
    const slit = Math.hypot(o.x / 0.068, (o.y - 0.107) / 0.03);
    if (r > 1.12 && (o.z < 0.03 || slit > 1.06)) return tissue.head(out).stain(0.8 * sstep(1.5, 1.05, r));
    const deep = clamp01(Math.max(sstep(0.86 + 0.12 * n, 0.5, r), orbit));
    // Swollen and purple on the slope, torn open to red further in, and nearly black at the bottom of it.
    out.set(skin, 0.36).tint(BRUISE, 0.16 + 0.6 * sstep(1.6, 0.85, r)).shade(0.8 + 0.2 * n).stain(0.85 * sstep(1.25, 0.8, r));
    if (deep > 0.03) out.blood(deep, 0.25 + 0.6 * Math.max(orbit, sstep(0.62, 0.2, r))).shade(1 - 0.62 * sstep(0.75, 0.25, r));
    return out;
  });
  // The brain, in the one place the skull is open to it.
  const brain = onWound(0.012, 0.012, 0);
  blob(s, 18, 12, (d, p) => {
    p.copy(brain).addScaledVector(ALONG, d.x * 0.02).addScaledVector(UP, d.y * 0.013)
      .addScaledVector(CRUSH_IN, -d.z * 0.007 * (1 + 0.3 * noise(d.x * 3, d.y * 3, d.z * 3)));
  }, (p, out) => tissue.brain(out, 0.3 + 0.3 * noise(p.x * 120, p.y * 120, p.z * 120)).blood(0.5 + 0.3 * noise(p.x * 70, p.y * 70, p.z * 70), 0.3));
  // The side of his skull in five pieces, no two alike, each driven in its own way.
  plate(s, [[-0.62, 0.5], [0.02, 0.8], [-0.02, 0.36], [-0.34, 0.12]], [0.012, 0.016], 1.3);
  plate(s, [[0.1, 0.78], [0.72, 0.42], [0.42, 0.3], [0.08, 0.5]], [-0.004, 0.02], 2.9);
  plate(s, [[0.78, 0.3], [0.74, -0.34], [0.2, -0.16], [0.4, 0.16]], [0.02, -0.006], 4.1);
  plate(s, [[0.62, -0.46], [0.02, -0.74], [-0.2, -0.24], [0.12, -0.12]], [0.004, -0.018], 5.7);
  plate(s, [[-0.44, 0.02], [-0.06, 0.16], [-0.24, -0.2]], [-0.022, 0.01], 7.2);
  // The cheekbone, snapped: two short straight ends that no longer meet, one of them out through the skin.
  for (const [from, to, r] of [[onWound(-0.052, -0.018, 0.001), onWound(-0.03, -0.034, 0.012), 0.0062], [onWound(0.004, -0.024, 0.002), onWound(-0.014, -0.012, 0.009), 0.0052]] as const) {
    tube(s, [from, from.clone().lerp(to, 0.5), from.clone().lerp(to, 0.8), to], (k) => r * [1, 0.95, 0.8, 0.3][k]!,
      (p, out) => { const n = noise(p.x * 160, p.y * 160, p.z * 160); return tissue.bone(out, 0.85).shade(0.75).stain(0.5 + 0.4 * n).blood(clamp01(0.25 + 0.5 * n), 0.25); }, { sides: 6, squash: 0.6 });
  }
  // The broken orbit: a rim with its outer side gone.
  tube(s, curve([v3(0.05, 0.117, 0.056), v3(0.034, 0.12, 0.071), v3(0.018, 0.111, 0.078), v3(0.017, 0.094, 0.079), v3(0.032, 0.083, 0.07)], 12),
    (_i, t) => 0.0042 * (0.7 + 0.4 * Math.sin(t * Math.PI)),
    (p, out) => p.y > 0.113 ? tissue.bone(out, 0.8).stain(0.6) : tissue.muscle(out, 0.35).blood(0.6, 0.3), { sides: 6 });
  // Skin torn along the top of it and hanging in.
  for (const [u, v, w, l] of [[0.03, 0.05, 0.012, 0.02], [-0.012, 0.052, 0.014, 0.026], [-0.052, 0.022, 0.01, 0.02], [0.05, -0.03, 0.011, 0.018]] as const) {
    const a = onWound(u, v, 0.003), b = onWound(u * 0.62, v - l, 0.009);
    scrap(s, a, b, w, (p, out, i) => i < 2 ? out.set(skin, 0.4).tint(BRUISE, 0.5).stain(0.8) : tissue.muscle(out, 0.4 + 0.3 * noise(p.x * 150, p.y * 150, 1)).blood(0.5, 0.2), 0.12);
  }
  // The whole eye, wide open.
  eyeGlobe(s, v3(-0.032, 0.108, 0.081), v3(0.1, 0.05, 1), 0.0128);
  for (const sign of [-1, 1]) {
    tube(s, curve([v3(-0.052, 0.107, 0.08), v3(-0.032, 0.108 + sign * 0.0115, 0.092), v3(-0.012, 0.107, 0.083)], 10),
      () => 0.0036, (_, out) => out.set(skin, 0.37).tint(BRUISE, 0.3).stain(0.2));
  }
  // Running down his cheek and off the jaw.
  for (const [u, v, len, w] of [[-0.04, -0.026, 0.055, 0.004], [-0.016, -0.04, 0.05, 0.0045], [0.012, -0.044, 0.045, 0.0036]] as const) {
    const pts = Array.from({ length: 8 }, (_, i) => {
      const p = CRUSH_AT.clone().addScaledVector(ALONG, u + 0.003 * Math.sin(i * 1.3)).addScaledVector(UP, v - (i / 7) * len);
      const d = v3(p.x, 0, p.z).normalize();
      hoodAt(v3(d.x * 0.9, (p.y - 0.087) / 0.121, d.z * 0.9).normalize(), -0.0025, _q);
      const o = _q.clone();
      bend(o);
      return o;
    });
    tube(s, pts, (_i, t) => w * (0.6 + 0.5 * Math.sin(t * Math.PI)), (_, out) => tissue.pool(out), { sides: 5, squash: 0.45 });
  }
  neckColumn(s, p => 0.75 * sstep(-0.05, 0.05, p.x) * sstep(-0.1, 0.02, p.y), { top: 0.035, bottom: -0.09 });
  return s;
}

let soup: Soup | null = null;
const geos = new Map<string, THREE.BufferGeometry>();

/** The head to mount with `char.standIn(HB.head, head, true)`, and the eye on it: whoever mounts it moves `eye` each frame. */
export function buildSideCrush(fit: StumpFit, patch?: StumpPatch, char?: CharacterInstance): { head: THREE.Mesh; eye: FaceStrand } {
  const hood = new THREE.Color(fit.headColor), key = [fit.neck, fit.head, hood.getHex()].join('|');
  const warp = makeWarp(fit);
  let g = geos.get(key);
  if (!g) {
    g = (soup ??= crushSoup()).geometry(warp);
    dyeHood(g, hood);
    g.name = 'stump:sideCrush';
    geos.set(key, g);
  }
  const geometry = fitFaceShell(g, char, fit.scale, false, blow);
  const material = stumpMaterial({ neck: fit.neckColor, head: fit.headColor, look: fit.look }, patch);
  headGeoMeta.set(geometry, { neck: fit.neck, head: fit.head });
  const head = new THREE.Mesh(geometry, material);
  head.name = 'stump:sideCrush';
  head.scale.setScalar(fit.scale);
  head.castShadow = head.receiveShadow = true;
  const socket = CRUSH_SOCKET.clone();
  warp(socket);
  return { head, eye: new FaceStrand(socket, 1, false, material, head, 0, socket.z - 0.016, 0.6, 0.085) };
}
