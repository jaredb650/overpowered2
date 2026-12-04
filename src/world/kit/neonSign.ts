/**
 * Dynamic-atlas neon sign helper for any map: draws arbitrary title text with an optional small-print
 * subtitle in any area colour, packed into a single emissive canvas atlas (one draw call per map).
 *
 * Area signs are rendered at high resolution with multi-pass neon glow + hot core lettering and mounted
 * inside bevelled dark-steel frames on chamfered truss gantries so they read cleanly from 150 m+ at dusk
 * and night. Smaller kiosk plates share the same atlas.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import type { Kit } from './kit';

const DRAW_W = 1024;
const DRAW_H = 320;
const ATLAS_SCALE = 0.5;
const CELL_W = DRAW_W * ATLAS_SCALE;
const CELL_H = DRAW_H * ATLAS_SCALE;
const COLS = 4;

export interface NeonSignDef {
  /** Main headline text (drawn uppercase/bold). */
  readonly title: string;
  /** Optional small-print line underneath the headline. */
  readonly subtitle?: string;
  /** Hex colour string for the neon tubes & border (e.g. '#38e8ff'). */
  readonly color: string;
  /** Dark backing fill (defaults to deep tinted industrial slate). */
  readonly bg?: string;
  /** 'gantry' = large area sign, 'plate' = compact terminal kiosk or distance board plate. */
  readonly variant?: 'gantry' | 'plate';
}

export interface PlaceNeonSignOpts extends NeonSignDef {
  /** World X center of sign. */
  readonly x: number;
  /** World Z center of sign. */
  readonly z: number;
  /** Bottom Y of the sign housing above ground. */
  readonly bottomY: number;
  /** Signboard width (m). */
  readonly width: number;
  /** Signboard height (m). */
  readonly height: number;
  /** Facing yaw in radians (0 = faces +Z south, Math.PI = faces -Z north, Math.PI/2 = faces +X east, -Math.PI/2 = faces -X west). */
  readonly yaw?: number;
  /** Support style: 'gantry' (twin truss towers), 'pylon' (twin angled columns), 'wall' (bracket mount only, no legs). */
  readonly mount?: 'gantry' | 'pylon' | 'wall';
  /** Ground Y where support legs anchor (default 0). */
  readonly groundY?: number;
  /** Draw the neon face on both front (+Z) and back (-Z) so it reads from both directions. */
  readonly doubleSided?: boolean;
  /** Optional subtle baked light radius to spill area-colour glow onto nearby architecture (0 = off). */
  readonly glowRadius?: number;
}

const activeNeon: NeonSignDef[] = [];
const activeKey = new Map<string, number>();
let neonRows = 1;

/** Clears the dynamic neon sign atlas before authoring a new map. */
export function resetNeonAtlas(): void {
  activeNeon.length = 0;
  activeKey.clear();
  neonRows = 1;
}

/** Registers a neon sign entry and returns its atlas slot index (deduplicated by content). */
export function registerNeonSign(def: NeonSignDef): number {
  const key = `${def.variant ?? 'gantry'}|${def.color}|${def.bg ?? ''}|${def.title}|${def.subtitle ?? ''}`;
  let slot = activeKey.get(key);
  if (slot === undefined) {
    slot = activeNeon.length;
    activeNeon.push(def);
    activeKey.set(key, slot);
  }
  return slot;
}

/** Returns raw UV rect `[u0, rowBottom, u1, rowTop]` for `Geo.quadRect`; finalized in `Geo.finish`. */
export function neonSignRect(slot: number): [number, number, number, number] {
  const c = slot % COLS;
  const r = Math.floor(slot / COLS);
  return [c / COLS, r + 1, (c + 1) / COLS, r];
}

/** Normalizes raw row numbers written by `neonSignRect()` into [0, 1] V coordinates. */
export function finalizeNeonUVs(uv: Float32Array, nv: number): void {
  neonRows = Math.max(1, Math.ceil(activeNeon.length / COLS));
  const invRows = 1 / neonRows;
  for (let i = 0; i < nv; i++) {
    const o = i * 2 + 1;
    uv[o] = 1 - uv[o]! * invRows;
  }
}

/** Number of unique neon signs currently registered for the active map. */
export function activeNeonCount(): number {
  return activeNeon.length;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.split('').map(ch => ch + ch).join('') : clean, 16);
  if (!Number.isFinite(n)) return [56, 232, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbStr(r: number, g: number, b: number, a = 1): string {
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${a})`;
}

function paintNeonAtlas(): HTMLCanvasElement {
  const list = activeNeon.length > 0
    ? activeNeon
    : [{ title: 'PROVING GROUND', subtitle: 'OFFLINE', color: '#38e8ff' }];
  const rows = Math.max(1, Math.ceil(list.length / COLS));
  neonRows = rows;
  const canvas = document.createElement('canvas');
  canvas.width = CELL_W * COLS;
  canvas.height = CELL_H * rows;
  const c = canvas.getContext('2d')!;
  c.scale(ATLAS_SCALE, ATLAS_SCALE);
  c.textBaseline = 'middle';
  c.textAlign = 'center';

  for (let i = 0; i < list.length; i++) {
    const def = list[i]!;
    const x = (i % COLS) * DRAW_W;
    const y = Math.floor(i / COLS) * DRAW_H;
    const [cr, cg, cb] = parseHexRgb(def.color);
    const isPlate = def.variant === 'plate';
    const hasSub = Boolean(def.subtitle && def.subtitle.trim().length > 0);

    // Deep tinted backing so bright neon lettering holds maximal contrast against night & dusk skies.
    c.fillStyle = def.bg ?? rgbStr(cr * 0.055 + 4, cg * 0.055 + 7, cb * 0.065 + 12, 1);
    c.fillRect(x, y, DRAW_W, DRAW_H);

    // Subtle horizontal industrial scan ribs across the signboard face.
    c.fillStyle = rgbStr(cr, cg, cb, 0.045);
    for (let sy = y + 18; sy < y + DRAW_H - 18; sy += 16) {
      c.fillRect(x + 20, sy, DRAW_W - 40, 3);
    }

    // Outer neon border tube with tight halo + crisp inner filament.
    const pad = isPlate ? 16 : 20;
    const bw = DRAW_W - pad * 2;
    const bh = DRAW_H - pad * 2;
    c.save();
    c.shadowColor = rgbStr(cr, cg, cb, 0.90);
    c.shadowBlur = isPlate ? 10 : 14;
    c.strokeStyle = def.color;
    c.lineWidth = isPlate ? 7 : 9;
    c.strokeRect(x + pad, y + pad, bw, bh);
    c.shadowBlur = 0;
    // Inner hot filament along the border.
    c.strokeStyle = rgbStr(Math.min(255, cr + 120), Math.min(255, cg + 120), Math.min(255, cb + 120), 0.92);
    c.lineWidth = isPlate ? 2.5 : 3;
    c.strokeRect(x + pad, y + pad, bw, bh);
    c.restore();

    // Chamfered corner accent ticks.
    const tick = isPlate ? 24 : 32;
    c.fillStyle = def.color;
    c.fillRect(x + pad + 10, y + pad + 10, tick, 4);
    c.fillRect(x + pad + 10, y + pad + 10, 4, tick);
    c.fillRect(x + DRAW_W - pad - 10 - tick, y + pad + 10, tick, 4);
    c.fillRect(x + DRAW_W - pad - 14, y + pad + 10, 4, tick);
    c.fillRect(x + pad + 10, y + DRAW_H - pad - 14, tick, 4);
    c.fillRect(x + pad + 10, y + DRAW_H - pad - 10 - tick, 4, tick);
    c.fillRect(x + DRAW_W - pad - 10 - tick, y + DRAW_H - pad - 14, tick, 4);
    c.fillRect(x + DRAW_W - pad - 14, y + DRAW_H - pad - 10 - tick, 4, tick);

    // Main title lettering — crisp bold sans/monospace with controlled halo so letter gaps stay sharp at 150-200 m.
    const title = def.title.toUpperCase();
    const titleSize = isPlate ? (hasSub ? 114 : 144) : (hasSub ? 132 : 162);
    const titleY = hasSub ? y + DRAW_H * 0.40 : y + DRAW_H * 0.52;
    c.font = `900 ${titleSize}px "Arial Black", "Helvetica Neue", ui-sans-serif, sans-serif`;
    const maxW = DRAW_W - (isPlate ? 88 : 108);
    const measured = Math.max(1, c.measureText(title).width);
    const scaleX = Math.min(1, maxW / measured);

    c.save();
    c.translate(x + DRAW_W / 2, titleY);
    c.scale(scaleX, 1);
    // Pass 1: controlled coloured neon halo (tight enough to keep counter-spaces clean)
    c.shadowColor = def.color;
    c.shadowBlur = isPlate ? 10 : 15;
    c.fillStyle = def.color;
    c.fillText(title, 0, 0);
    // Pass 2: crisp coloured tube outline
    c.shadowBlur = 4;
    c.lineWidth = isPlate ? 3 : 4;
    c.strokeStyle = def.color;
    c.strokeText(title, 0, 0);
    // Pass 3: high-contrast bright neon core
    c.shadowBlur = 0;
    c.fillStyle = rgbStr(
      Math.min(255, cr * 0.45 + 150),
      Math.min(255, cg * 0.45 + 150),
      Math.min(255, cb * 0.45 + 150),
      1,
    );
    c.fillText(title, 0, 0);
    c.restore();

    if (hasSub) {
      const sub = def.subtitle!;
      // Thin separator rule under title.
      const ruleY = y + DRAW_H * 0.66;
      c.fillStyle = rgbStr(cr, cg, cb, 0.55);
      c.fillRect(x + 84, ruleY, DRAW_W - 168, 3);

      const subSize = isPlate ? 44 : 52;
      c.font = `700 ${subSize}px ui-monospace, Menlo, Consolas, monospace`;
      const subW = Math.max(1, c.measureText(sub).width);
      const subScale = Math.min(1, (DRAW_W - 110) / subW);
      c.save();
      c.translate(x + DRAW_W / 2, y + DRAW_H * 0.81);
      c.scale(subScale, 1);
      c.shadowColor = def.color;
      c.shadowBlur = 6;
      c.fillStyle = def.color;
      c.fillText(sub, 0, 0);
      c.shadowBlur = 0;
      c.fillStyle = rgbStr(
        Math.min(255, cr * 0.50 + 138),
        Math.min(255, cg * 0.50 + 138),
        Math.min(255, cb * 0.50 + 138),
        0.96,
      );
      c.fillText(sub, 0, 0);
      c.restore();
    }
  }
  return canvas;
}

/** Builds the shared emissive neon-sign material for the current map (one draw call for all signs). */
export function buildNeonMaterial(ctx: Ctx): THREE.Material {
  const tex = new THREE.CanvasTexture(paintNeonAtlas());
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  const m = new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: 0xffffff,
    emissiveIntensity: 1.55,
    roughness: 0.38,
    metalness: 0.1,
  });
  const patched = ctx.render.materials?.patch?.(m);
  return patched instanceof THREE.Material ? patched : m;
}

/**
 * Places a 3D neon sign assembly with bevelled steel backing housing, structural brackets, and optional
 * twin-truss gantry or angled pylons. All geometry merges into `k.geo` and all neon faces share the
 * single `'neon'` atlas bucket.
 */
export function placeNeonSign(k: Kit, opts: PlaceNeonSignOpts): void {
  const g = k.geo;
  const slot = registerNeonSign(opts);
  const [u0, v0, u1, v1] = neonSignRect(slot);
  const yaw = opts.yaw ?? 0;
  const mount = opts.mount ?? 'gantry';
  const groundY = opts.groundY ?? 0;
  const hw = opts.width / 2;
  const hh = opts.height / 2;
  const midY = opts.bottomY + hh;
  const depth = Math.max(0.45, Math.min(1.4, opts.height * 0.14));
  const hd = depth / 2;
  const trim = Math.max(0.18, Math.min(0.42, opts.height * 0.055));

  k.push(opts.x, 0, opts.z, yaw);

  // Bevelled dark-steel signboard cabinet + outer industrial flange frame.
  g.use('steelDark').tint(0.32, 0.36, 0.42);
  g.bevel(0, midY, 0, hw + trim, hh + trim, hd, Math.min(0.14, trim * 0.45));
  // Top rain hood & bottom service lip.
  g.use('steel').tint(0.42, 0.46, 0.54);
  g.bevel(0, midY + hh + trim + 0.08, hd * 0.25, hw + trim * 1.15, 0.12, hd + 0.18, 0.04);
  g.bevel(0, midY - hh - trim - 0.08, hd * 0.15, hw + trim * 1.1, 0.10, hd + 0.12, 0.04);
  // Structural rear vertical ribs.
  const ribCount = Math.max(2, Math.min(6, Math.round(opts.width / 6)));
  for (let i = 0; i <= ribCount; i++) {
    const rx = -hw * 0.86 + (i / ribCount) * (hw * 1.72);
    g.use('steelDark').tint(0.28, 0.32, 0.38);
    g.bevel(rx, midY, -hd - 0.14, 0.14, hh + trim * 0.6, 0.14, 0.03);
  }
  g.tint(1);

  // Front neon face (+Z).
  g.use('neon').tint(1);
  g.quadRect(-hw, opts.bottomY, hd + 0.035, hw, opts.bottomY + opts.height, u0, v0, u1, v1);

  // Optional back neon face (-Z) for two-way readability.
  if (opts.doubleSided) {
    k.push(0, 0, 0, Math.PI);
    g.use('neon').tint(1);
    g.quadRect(-hw, opts.bottomY, hd + 0.035, hw, opts.bottomY + opts.height, u0, v0, u1, v1);
    k.pop();
  }

  // Support structure (truss gantry or twin angled pylons).
  const legH = opts.bottomY - groundY;
  if (mount !== 'wall' && legH > 0.5) {
    const spanX = mount === 'gantry' ? hw + 1.15 : hw * 0.72;
    for (const s of [-1, 1]) {
      const lx = s * spanX;
      // Chamfered concrete footing plinth.
      g.use('concreteDark').tint(0.48, 0.52, 0.58);
      g.bevel(lx, groundY + 0.55, 0, 1.15, 0.55, 1.15, 0.12);
      g.use('hazard').tint(0.92, 0.88, 0.72);
      g.box(lx, groundY + 1.14, 0, 1.02, 0.10, 1.02);
      g.tint(1);

      if (mount === 'gantry') {
        // Twin steel I-beam tower columns with diagonal X-bracing bays.
        const colSep = 0.62;
        g.use('steelDark').tint(0.36, 0.40, 0.46);
        for (const dz of [-colSep, colSep]) {
          g.bevel(lx, groundY + 1.1 + (legH + hh) / 2, dz, 0.24, (legH + hh) / 2, 0.24, 0.04);
        }
        // Horizontal rungs & diagonal cross-braces.
        const bays = Math.max(2, Math.round(legH / 2.6));
        const bayH = legH / bays;
        g.use('steel').tint(0.46, 0.50, 0.58);
        for (let b = 0; b <= bays; b++) {
          const by = groundY + 1.1 + b * bayH;
          if (by < opts.bottomY + opts.height) {
            g.bevel(lx, by, 0, 0.14, 0.10, colSep + 0.12, 0.02);
          }
          if (b < bays) {
            const by0 = groundY + 1.1 + b * bayH;
            const by1 = by0 + bayH;
            g.cyl(lx, by0, -colSep, lx, by1, colSep, 0.06, 0.06, 6);
            g.cyl(lx, by0, colSep, lx, by1, -colSep, 0.06, 0.06, 6);
          }
        }
        // Gusset tie into signboard side.
        g.use('steelDark').tint(0.34, 0.38, 0.44);
        g.bevel(lx - s * 0.62, midY, 0, 0.62, hh * 0.72, 0.26, 0.04);
        // Solid base collider on each tower foot so nothing clips through the pylon.
        k.collide(lx, groundY + (legH + hh) / 2, 0, 0.95, (legH + hh) / 2, 0.95, 'metal', false);
      } else {
        // Sleek chamfered single pylon column with diagonal knee brace.
        g.use('steelDark').tint(0.36, 0.40, 0.46);
        g.bevel(lx, groundY + 1.1 + legH / 2, 0, 0.36, legH / 2, 0.36, 0.06);
        g.use('steel').tint(0.46, 0.50, 0.58);
        g.cyl(lx, groundY + legH - 1.4, 0, lx - s * 1.4, opts.bottomY, 0, 0.12, 0.12, 6);
        k.collide(lx, groundY + legH / 2, 0, 0.65, legH / 2, 0.65, 'metal', false);
      }
    }
    // Horizontal bottom truss girder connecting the two towers under the signboard.
    if (mount === 'gantry') {
      g.use('steelDark').tint(0.32, 0.36, 0.42);
      g.bevel(0, opts.bottomY - 0.48, 0, spanX, 0.22, 0.46, 0.04);
      g.tint(1);
    }
  }

  // Optional baked night glow from the sign into the surrounding light volume.
  if (opts.glowRadius && opts.glowRadius > 0) {
    const hexNum = parseInt(opts.color.replace('#', ''), 16);
    const col = Number.isFinite(hexNum) ? hexNum : 0x38e8ff;
    k.light(0, midY, hd + 2.4, col, 48, opts.glowRadius);
    if (opts.doubleSided) k.light(0, midY, -hd - 2.4, col, 48, opts.glowRadius);
  }

  g.tint(1);
  k.pop();
}

/**
 * Draws a compact lit neon name plate in the caller's current local frame (`k.push` / `k.pop`),
 * centered at `(cx, cy, z)` facing local `+Z`. Shares the same single `'neon'` atlas draw call.
 */
export function placeKioskPlate(
  k: Kit,
  title: string,
  color: string,
  cx: number,
  cy: number,
  z: number,
  width: number,
  height: number,
  subtitle?: string,
): void {
  const slot = registerNeonSign({ title, subtitle, color, variant: 'plate' });
  const [u0, v0, u1, v1] = neonSignRect(slot);
  const hw = width / 2;
  const hh = height / 2;
  k.geo.use('neon').tint(1);
  k.geo.quadRect(cx - hw, cy - hh, z, cx + hw, cy + hh, u0, v0, u1, v1);
}
