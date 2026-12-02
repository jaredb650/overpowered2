/**
 * Tag Visor Lock Ring + Persistent Through-Wall Tactical Overlay + Scramble Subtitles (docs/proposals/implants-v2.md).
 *
 * Pooled DOM nodes moved via CSS transforms — zero per-frame allocations, zero draw calls.
 * Renders:
 *   1. Center circular lock reticle while the 15 s Tag visor window is open.
 *   2. Persistent through-wall cards over every tagged enemy/vehicle: live HP bar, armour plates,
 *      weak-spot / vitals diamond markers (HEAD, VITALS, FUEL TANK, vehicle weak zones),
 *      and status pills (DOWNED · ALIVE in red, SCRAMBLED in magenta, TAGGED in amber).
 *   3. Overhead unhinged subtitle-only lines for scrambled targets (zero TTS voice playback).
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import type { Chips } from '../../contracts/chips';
import type { ScrambleChip, ScrambledStatus } from '../../contracts/scramble';
import type { TagChip, TaggedInfo } from '../../contracts/tag';
import { EnemyBracketPool } from '../../vehicles/vision';
import { div, span } from '../dom';

const MAX_TAG_CARDS = 24;
const MAX_WEAK_PINS = 48;
const RING_R = 26;
const RING_CIRC = 2 * Math.PI * RING_R;

const _proj = new THREE.Vector3();

interface TagCardSlot {
  el: HTMLElement;
  name: HTMLElement;
  badge: HTMLElement;
  hpFill: HTMLElement;
  hpText: HTMLElement;
  armRow: HTMLElement;
  sub: HTMLElement;
}

interface WeakPinSlot {
  el: HTMLElement;
  label: HTMLElement;
}

interface TagHost {
  chips?: Chips;
  tag?: TagChip;
  scramble?: ScrambleChip;
}

export class TagHud {
  readonly el: HTMLElement;
  private readonly thermalBrackets: EnemyBracketPool;
  private readonly reticle: HTMLElement;
  private readonly ringArc: SVGCircleElement;
  private readonly reticleLabel: HTMLElement;
  private readonly reticleTimer: HTMLElement;
  private readonly cards: TagCardSlot[] = [];
  private readonly pins: WeakPinSlot[] = [];
  private readonly scrambleByUid = new Map<number, ScrambledStatus>();
  private halfW = 720;
  private halfH = 450;

  constructor(private readonly ctx: Ctx) {
    this.el = div('tag-layer');
    this.thermalBrackets = new EnemyBracketPool();
    this.el.append(this.thermalBrackets.el);

    // Center Tag Visor circular lock reticle.
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 64 64');
    svg.setAttribute('class', 'tag-ring-svg');
    const bg = document.createElementNS(svgNS, 'circle');
    bg.setAttribute('cx', '32');
    bg.setAttribute('cy', '32');
    bg.setAttribute('r', String(RING_R));
    bg.setAttribute('class', 'tag-ring-bg');
    const arc = document.createElementNS(svgNS, 'circle');
    arc.setAttribute('cx', '32');
    arc.setAttribute('cy', '32');
    arc.setAttribute('r', String(RING_R));
    arc.setAttribute('class', 'tag-ring-fg');
    arc.setAttribute('stroke-dasharray', String(RING_CIRC));
    arc.setAttribute('stroke-dashoffset', String(RING_CIRC));
    svg.append(bg, arc);
    this.ringArc = arc;

    this.reticleLabel = span('tag-ret-lbl', 'SCANNING');
    this.reticleTimer = span('tag-ret-tmr', '15.0s');
    this.reticle = div('tag-reticle', svg, div('tag-ret-meta', this.reticleLabel, this.reticleTimer));
    this.reticle.style.display = 'none';
    this.el.append(this.reticle);

    // Pooled through-wall tactical cards.
    for (let i = 0; i < MAX_TAG_CARDS; i++) {
      const name = span('tg-name');
      const badge = span('tg-badge');
      const hpFill = div('tg-hp-fill');
      const hpText = span('tg-hp-txt');
      const armRow = div('tg-arm');
      const sub = div('tg-sub');
      const el = div('tg-card',
        sub,
        div('tg-head', name, badge),
        div('tg-hp-row', div('tg-hp-bar', hpFill), hpText),
        armRow,
      );
      el.style.display = 'none';
      this.el.append(el);
      this.cards.push({ el, name, badge, hpFill, hpText, armRow, sub });
    }

    // Pooled weak-spot & vitals diamond reticles.
    for (let i = 0; i < MAX_WEAK_PINS; i++) {
      const label = span('tg-wk-lbl');
      const el = div('tg-wk', span('tg-wk-dot'), label);
      el.style.display = 'none';
      this.el.append(el);
      this.pins.push({ el, label });
    }

    this.measure();
  }

  measure(): void {
    this.halfW = (typeof innerWidth === 'number' ? innerWidth : 1440) / 2;
    this.halfH = (typeof innerHeight === 'number' ? innerHeight : 900) / 2;
  }

  private project(worldPos: THREE.Vector3, cam: THREE.Camera): { x: number; y: number } | null {
    _proj.copy(worldPos).project(cam);
    // Reject points behind the camera.
    if (_proj.z < -1 || _proj.z > 1) return null;
    const x = (_proj.x + 1) * this.halfW;
    const y = (1 - _proj.y) * this.halfH;
    if (x < -80 || x > this.halfW * 2 + 80 || y < -80 || y > this.halfH * 2 + 80) return null;
    return { x, y };
  }

  update(): void {
    const contracts = this.ctx.contracts as unknown as TagHost | undefined;
    const chips = contracts?.chips;
    const tag = contracts?.tag;
    const scramble = contracts?.scramble;
    const cam = this.ctx.render?.camera;
    if (!cam) {
      this.hideAll();
      return;
    }

    // 0. On-foot Thermal Vision target brackets (shared EnemyBracketPool from src/vehicles/vision.ts).
    const showThermal = Boolean(chips?.thermal && !this.ctx.player.parked);
    this.thermalBrackets.update(this.ctx, {
      show: showThermal,
      width: this.halfW * 2,
      height: this.halfH * 2,
      deadOrAlive: true,
      corpses: chips?.sonar.readCorpses(),
    });

    if (!tag) {
      this.reticle.style.display = 'none';
      for (const c of this.cards) c.el.style.display = 'none';
      for (const p of this.pins) p.el.style.display = 'none';
      return;
    }

    // 1. Center visor lock reticle.
    const lock = tag.lockState();
    if (lock.active) {
      this.reticle.style.display = '';
      this.reticle.classList.toggle('locked', lock.alreadyTagged);
      this.reticle.classList.toggle('locking', !lock.alreadyTagged && lock.progress > 0);
      this.ringArc.setAttribute('stroke-dashoffset', String(RING_CIRC * (1 - lock.progress)));
      this.reticleLabel.textContent = lock.targetName
        ? (lock.alreadyTagged ? `TAGGED · ${lock.targetName}` : `LOCKING · ${lock.targetName}`)
        : 'TAG VISOR · AIM AT TARGET';
      this.reticleTimer.textContent = `${lock.remaining.toFixed(1)}s`;
    } else {
      this.reticle.style.display = 'none';
    }

    // 2. Index active scramble states by uid.
    this.scrambleByUid.clear();
    if (scramble) {
      for (const s of scramble.readScrambled()) this.scrambleByUid.set(s.uid, s);
    }

    // 3. Project tagged enemies & vehicles + their weak-spot reticles.
    const tagged: readonly TaggedInfo[] = tag.readTagged();
    let cardIdx = 0;
    let pinIdx = 0;

    for (let i = 0; i < tagged.length && cardIdx < MAX_TAG_CARDS; i++) {
      const t = tagged[i]!;
      const p = this.project(t.headPos, cam);
      if (!p) continue;

      const slot = this.cards[cardIdx++]!;
      const scr = this.scrambleByUid.get(t.uid);
      slot.el.style.display = '';
      slot.el.style.transform = `translate3d(${Math.round(p.x)}px, ${Math.round(p.y)}px, 0)`;
      slot.el.classList.toggle('scrambled', !!scr);
      slot.el.classList.toggle('downed', t.downed && !scr);

      slot.name.textContent = t.name;
      if (scr) {
        slot.badge.textContent = scr.badge;
      } else if (t.downed) {
        slot.badge.textContent = 'DOWNED · ALIVE';
      } else {
        slot.badge.textContent = t.shared ? 'TAG · TEAM' : 'TAGGED';
      }

      const hpPct = Math.max(0, Math.min(100, (t.health / Math.max(1, t.maxHealth)) * 100));
      slot.hpFill.style.width = `${hpPct.toFixed(1)}%`;
      slot.hpText.textContent = `${t.health}/${t.maxHealth}`;

      // Armour & plate readout.
      const parts: string[] = [];
      if (t.armor > 0) parts.push(`ARM ${t.armor}`);
      if (t.platesTotal > 0) {
        parts.push(t.kind === 'vehicle' ? `PARTS ${t.platesIntact}/${t.platesTotal}` : `PLATES ${t.platesIntact}/${t.platesTotal}`);
      }
      if (parts.length > 0) {
        slot.armRow.style.display = '';
        slot.armRow.textContent = parts.join(' · ');
      } else {
        slot.armRow.style.display = 'none';
      }

      // Unhinged subtitle-only line when scrambled.
      if (scr && scr.lineRemaining > 0) {
        slot.sub.style.display = '';
        slot.sub.textContent = `"${scr.line}"`;
      } else {
        slot.sub.style.display = 'none';
      }

      // Weak-spot & vitals reticles (show up to 3 per tagged target).
      for (let w = 0; w < t.weakspots.length && pinIdx < MAX_WEAK_PINS; w++) {
        const wk = t.weakspots[w]!;
        const wp = this.project(wk.pos, cam);
        if (!wp) continue;
        const pin = this.pins[pinIdx++]!;
        pin.el.style.display = '';
        pin.el.style.transform = `translate3d(${Math.round(wp.x)}px, ${Math.round(wp.y)}px, 0)`;
        pin.el.classList.toggle('crit', wk.critical);
        pin.label.textContent = wk.label;
      }
    }

    // Hide unused pooled slots.
    for (let i = cardIdx; i < MAX_TAG_CARDS; i++) this.cards[i]!.el.style.display = 'none';
    for (let i = pinIdx; i < MAX_WEAK_PINS; i++) this.pins[i]!.el.style.display = 'none';
  }

  hideAll(): void {
    this.thermalBrackets.hideAll();
    this.reticle.style.display = 'none';
    for (const c of this.cards) c.el.style.display = 'none';
    for (const p of this.pins) p.el.style.display = 'none';
  }

  reset(): void {
    this.hideAll();
  }
}
