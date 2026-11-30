/**
 * The Tallow kit: the Rendering Works' props and set pieces for Campaign Mission 8, The Sump (`Form 7743-R`).
 * One library for all four maps (`sump_rim`, `sump_works`, `sump_deep`, `sump_kettle`) so they share one look.
 *
 * How it differs from the rest of `world/kit`: `props.ts` writes static geometry into a map's merged buckets.
 * These are objects: each `create*` returns a `THREE.Group` to add to the scene, plus the switches the mission needs
 * (a lamp that goes out, a shutter that rolls up, a lid that opens). Numbers come from `docs/notes/sump-models.md`.
 *
 * Use:
 *   1. `bindTallowKit(ctx)` once when the map loads, so the kit's materials take the engine's lighting.
 *   2. `create*()`, place the `group`, keep the handle if it has switches.
 *   3. Colliders are the map's: each piece exports its size (`CLONE_VAT`, `HOLDFAST_CRATE`, `LID_BRAKE`...).
 *   4. A long row of one static piece: `instanceTallowProp(piece.group, matrices)` draws it in a few calls.
 *   5. `handle.dispose()` frees what one copy owns; `disposeTallowKit()` frees the shared shapes and paint.
 *
 * Every piece is drawn in code: vertex-coloured steel, rubber, wax and glass, with stencils sprayed on a canvas.
 * Glow is kept to thin recessed lines and lit volumes, and the warm ones are the weakspots (amber `#ffad2a` on a
 * winch drum, `#ff8a1a` in a brake's pad window) and the sodium lamps the blackout takes away.
 *
 * | Piece | Call | Origin, facing |
 * |---|---|---|
 * | Clone vat, whole or shattered | `createCloneVat({ shattered, hasSilhouette, batch })` | floor centre, front +Z |
 * | Meat rail | `createMeatRailSpan({ length, hooks, drop })` | top of beam, runs along X |
 * | Shroud or carcass | `createHangingShroud({ kind, seed })` | the hook, hangs -Y |
 * | Misprint winch | `createMisprintWinch('feed' | 'repair' | 'tether')` | rail underside, shutter +Z and down |
 * | Sodium lamp | `createTallowLamp()` | ceiling, hangs -Y |
 * | Bore Lid | `createBoreLid()` | lid centre at rib bottoms, seam along X |
 * | Lid brake | `createLidBrake({ label })` | floor centre, pad window +Z, axle along Z |
 * | Holdfast crate | `createHoldfastCrate()` | floor centre |
 * | Bureau notice | `createBureauNoticeSign(text, { width, height, glow })` | back of plate, faces +Z |
 * | Rendering pot | `createRenderingPot({ full })` | floor centre, drain +Z |
 * | News monitor | `createCrackedNewsMonitor()` | floor centre, screen +Z |
 * | Boiling sump | `createBoilingSumpSurface(width, depth, { seed, bubbles })` | surface centre, liquid level |
 */
export {
  TALLOW, bindTallowKit, tallowMaterials, disposeTallowKit, instanceTallowProp, countTriangles, stencilDecal, layDecal,
  type TallowMaterials,
} from './tallowKit/core';
export { CLONE_VAT, createCloneVat, type CloneVat, type CloneVatOpts } from './tallowKit/vat';
export {
  MEAT_RAIL, SHROUD, createMeatRailSpan, createHangingShroud,
  type MeatRailSpan, type MeatRailOpts, type HangingShroud, type ShroudOpts, type ShroudKind,
} from './tallowKit/rail';
export { MISPRINT_WINCH, createMisprintWinch, type MisprintWinch, type NeedleArm } from './tallowKit/winch';
export { TALLOW_LAMP, createTallowLamp, type TallowLamp } from './tallowKit/lamp';
export { BORE_LID, LID_BRAKE, createBoreLid, createLidBrake, type BoreLid, type LidBrake, type LidBrakeOpts } from './tallowKit/lid';
export {
  HOLDFAST_CRATE, RENDERING_POT, NEWS_MONITOR, createHoldfastCrate, createBureauNoticeSign, createRenderingPot, createCrackedNewsMonitor,
  type TallowProp, type NoticeOpts, type RenderingPotOpts, type NewsMonitor,
} from './tallowKit/props';
export { createBoilingSumpSurface, type BoilingSump, type BoilingSumpOpts } from './tallowKit/sump';
