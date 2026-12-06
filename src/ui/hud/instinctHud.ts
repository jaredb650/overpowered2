/**
 * Katana Instinct HUD layer (single-player only):
 * - Slight dark-blue/slate radial screen dim while Instinct is held.
 * - Pooled 2D skull-and-crossbones SVG icons projected above every highlighted executable soldier's head.
 * - Bottom-center `[LMB] Execute` prompt when a target within 8 m with clear LOS is locked.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import type { InstinctHudMarker, InstinctHudState } from '../../core/gameplay';
import { clamp, damp } from '../../core/math';
import { div } from '../dom';

const MAX_SKULLS = 24;
const _v = new THREE.Vector3();

const SKULL_SVG = `<svg viewBox="0 0 32 32" width="30" height="30" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M5 25 L27 19 M5 19 L27 25" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
  <circle cx="5" cy="25" r="1.4" fill="currentColor"/><circle cx="27" cy="19" r="1.4" fill="currentColor"/>
  <circle cx="5" cy="19" r="1.4" fill="currentColor"/><circle cx="27" cy="25" r="1.4" fill="currentColor"/>
  <path d="M16 4 C10.6 4 7.4 7.4 7.4 11.8 C7.4 14.5 8.8 16.5 10.6 17.6 L11.2 21.0 L20.8 21.0 L21.4 17.6 C23.2 16.5 24.6 14.5 24.6 11.8 C24.6 7.4 21.4 4 16 4 Z" fill="currentColor"/>
  <circle cx="12.6" cy="12.2" r="2.2" fill="#090c12"/>
  <circle cx="19.4" cy="12.2" r="2.2" fill="#090c12"/>
  <path d="M16 14.6 L14.8 17.1 L17.2 17.1 Z" fill="#090c12"/>
  <path d="M13.2 18.8 V21.2 M16 18.8 V21.2 M18.8 18.8 V21.2" stroke="#090c12" stroke-width="1.2"/>
</svg>`;

interface SkullSlot {
  readonly el: HTMLElement;
  shown: boolean;
  targeted: boolean;
  qx: number;
  qy: number;
  qs: number;
}

export class InstinctHud {
  readonly el: HTMLElement;
  private readonly dimEl: HTMLElement;
  private readonly skullsLayer: HTMLElement;
  private readonly promptEl: HTMLElement;
  private readonly pool: SkullSlot[] = [];

  private width = 1280;
  private height = 720;
  private dimAlpha = 0;
  private active = false;
  private hasTarget = false;
  private markerCount = 0;
  private markers: readonly InstinctHudMarker[] = [];
  private promptShown = false;

  constructor(private readonly ctx: Ctx) {
    this.el = div('instinct-hud');
    Object.assign(this.el.style, {
      position: 'fixed',
      inset: '0',
      pointerEvents: 'none',
      zIndex: '12',
      overflow: 'hidden',
    });

    this.dimEl = div('instinct-dim');
    Object.assign(this.dimEl.style, {
      position: 'absolute',
      inset: '0',
      background: 'radial-gradient(circle at 50% 50%, rgba(6, 10, 18, 0.16) 24%, rgba(4, 6, 14, 0.48) 100%)',
      opacity: '0',
      transition: 'none',
    });

    this.skullsLayer = div('instinct-skulls');
    Object.assign(this.skullsLayer.style, {
      position: 'absolute',
      inset: '0',
    });

    for (let i = 0; i < MAX_SKULLS; i++) {
      const el = div('instinct-skull');
      el.innerHTML = SKULL_SVG;
      Object.assign(el.style, {
        position: 'absolute',
        left: '0',
        top: '0',
        width: '30px',
        height: '30px',
        marginLeft: '-15px',
        marginTop: '-15px',
        color: '#ffb07c',
        filter: 'drop-shadow(0 0 6px rgba(255, 92, 42, 0.7))',
        display: 'none',
        willChange: 'transform',
      });
      this.skullsLayer.append(el);
      this.pool.push({ el, shown: false, targeted: false, qx: NaN, qy: NaN, qs: NaN });
    }

    this.promptEl = div('instinct-prompt');
    this.promptEl.innerHTML = `<span style="display:inline-block;padding:2px 8px;margin-right:8px;border:1px solid #ff6a3a;border-radius:3px;color:#ff6a3a;font-weight:700;letter-spacing:0.06em;background:rgba(255,106,58,0.14)">LMB</span><span style="color:#f4f7fb;font-weight:600;letter-spacing:0.12em">EXECUTE</span>`;
    Object.assign(this.promptEl.style, {
      position: 'absolute',
      left: '50%',
      bottom: '19%',
      transform: 'translateX(-50%)',
      padding: '7px 16px',
      borderRadius: '4px',
      background: 'rgba(8, 12, 18, 0.78)',
      border: '1px solid rgba(255, 106, 58, 0.45)',
      boxShadow: '0 0 18px rgba(255, 86, 36, 0.25)',
      fontFamily: 'var(--font, ui-monospace, SFMono-Regular, Menlo, monospace)',
      fontSize: '14px',
      lineHeight: '1.2',
      whiteSpace: 'nowrap',
      display: 'none',
    });

    this.el.append(this.dimEl, this.skullsLayer, this.promptEl);
    this.measure();
  }

  measure(): void {
    this.width = innerWidth || 1280;
    this.height = innerHeight || 720;
  }

  setState(state: InstinctHudState | null): void {
    if (!state || !state.active) {
      this.active = false;
      this.hasTarget = false;
      this.markerCount = 0;
      this.markers = [];
      return;
    }
    this.active = true;
    this.hasTarget = state.hasTarget;
    this.markerCount = state.count;
    this.markers = state.markers;
  }

  reset(): void {
    this.active = false;
    this.hasTarget = false;
    this.markerCount = 0;
    this.markers = [];
    this.dimAlpha = 0;
    this.dimEl.style.opacity = '0';
    this.hidePrompt();
    this.hideSkulls(0);
  }

  private hidePrompt(): void {
    if (!this.promptShown) return;
    this.promptShown = false;
    this.promptEl.style.display = 'none';
  }

  private hideSkulls(from: number): void {
    for (let i = from; i < MAX_SKULLS; i++) {
      const slot = this.pool[i]!;
      if (slot.shown) {
        slot.shown = false;
        slot.el.style.display = 'none';
      }
    }
  }

  update(dt: number): void {
    const targetDim = this.active ? 1 : 0;
    this.dimAlpha = damp(this.dimAlpha, targetDim, 18, dt);
    if (this.dimAlpha < 0.005) this.dimAlpha = 0;
    this.dimEl.style.opacity = this.dimAlpha > 0 ? this.dimAlpha.toFixed(3) : '0';

    const showPrompt = this.active && this.hasTarget;
    if (showPrompt !== this.promptShown) {
      this.promptShown = showPrompt;
      this.promptEl.style.display = showPrompt ? '' : 'none';
    }

    if (!this.active || this.markerCount === 0) {
      this.hideSkulls(0);
      return;
    }

    const camera = this.ctx.render?.camera;
    if (!(camera instanceof THREE.Camera)) {
      this.hideSkulls(0);
      return;
    }

    const hw = this.width * 0.5;
    const hh = this.height * 0.5;
    const count = Math.min(this.markerCount, this.markers.length, MAX_SKULLS);
    let shownIdx = 0;

    for (let i = 0; i < count; i++) {
      const m = this.markers[i]!;
      _v.copy(m.position).applyMatrix4(camera.matrixWorldInverse);
      if (_v.z > -0.25) continue;
      const distScale = clamp(7.5 / -_v.z, 0.72, 1.35);
      _v.applyMatrix4(camera.projectionMatrix);
      if (Math.abs(_v.x) > 1.15 || Math.abs(_v.y) > 1.15) continue;

      const x = _v.x * hw + hw;
      const y = -_v.y * hh + hh;
      const slot = this.pool[shownIdx++]!;
      if (!slot.shown) {
        slot.shown = true;
        slot.el.style.display = '';
      }
      if (slot.targeted !== m.targeted) {
        slot.targeted = m.targeted;
        slot.el.style.color = m.targeted ? '#ff4a2e' : '#ffb07c';
        slot.el.style.filter = m.targeted
          ? 'drop-shadow(0 0 10px rgba(255, 68, 36, 0.95))'
          : 'drop-shadow(0 0 5px rgba(255, 118, 56, 0.65))';
      }
      const scale = distScale * (m.targeted ? 1.28 : 0.96);
      const qx = Math.round(x * 10);
      const qy = Math.round(y * 10);
      const qs = Math.round(scale * 1000);
      if (qx !== slot.qx || qy !== slot.qy || qs !== slot.qs) {
        slot.qx = qx;
        slot.qy = qy;
        slot.qs = qs;
        slot.el.style.transform = `translate3d(${(qx / 10).toFixed(1)}px,${(qy / 10).toFixed(1)}px,0) scale(${(qs / 1000).toFixed(3)})`;
      }
    }

    this.hideSkulls(shownIdx);
  }
}
