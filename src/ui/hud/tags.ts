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
import { div, Flag, Label, Shown, span } from '../dom';

const MAX_TAG_CARDS = 24;
const MAX_WEAK_PINS = 48;
const RING_R = 26;
const RING_CIRC = 2 * Math.PI * RING_R;

const _proj = new THREE.Vector3();

/** Moves a pooled element by a CSS transform, rebuilt only when its whole-pixel spot changes. */
class Spot {
  private x = NaN;
  private y = NaN;
  constructor(private readonly el: HTMLElement) {}
  set(x: number, y: number): void {
    const px = Math.round(x);
    const py = Math.round(y);
    if (px === this.x && py === this.y) return;
    this.x = px;
    this.y = py;
    this.el.style.transform = `translate3d(${px}px, ${py}px, 0)`;
  }
}

/** One pooled card: every write goes through a change check, so a still card costs no strings and no DOM work. */
interface TagCardSlot {
  shown: Shown;
  spot: Spot;
  scrambled: Flag;
  downed: Flag;
  name: Label;
  badge: Label;
  hpFill: HTMLElement;
  hpText: Label;
  armShown: Shown;
  arm: Label;
  subShown: Shown;
  sub: Label;
  /** What the strings were last built from. */
  hp: number;
  max: number;
  armor: number;
  intact: number;
  total: number;
  line: string;
}

interface WeakPinSlot {
  shown: Shown;
  spot: Spot;
  crit: Flag;
  label: Label;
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
  /** Vehicles' apart: an enemy and a vehicle can have the same uid. */
  private readonly vehicleScrambleByUid = new Map<number, ScrambledStatus>();
  private readonly reticleShown: Shown;
  private readonly reticleLocked: Flag;
  private readonly reticleLocking: Flag;
  private readonly reticleText: Label;
  private readonly reticleTime: Label;
  private ringQ = -1;
  private timeQ = -1;
  private halfW = 720;
  private halfH = 450;
  /** The last `project` result, in CSS pixels. */
  private px = 0;
  private py = 0;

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
    this.reticleShown = new Shown(this.reticle);
    this.reticleShown.set(false);
    this.reticleLocked = new Flag(this.reticle, 'locked');
    this.reticleLocking = new Flag(this.reticle, 'locking');
    this.reticleText = new Label(this.reticleLabel);
    this.reticleTime = new Label(this.reticleTimer);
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
      this.el.append(el);
      const shown = new Shown(el);
      shown.set(false);
      this.cards.push({
        shown, spot: new Spot(el), scrambled: new Flag(el, 'scrambled'), downed: new Flag(el, 'downed'),
        name: new Label(name), badge: new Label(badge), hpFill, hpText: new Label(hpText),
        armShown: new Shown(armRow), arm: new Label(armRow), subShown: new Shown(sub), sub: new Label(sub),
        hp: -1, max: -1, armor: -1, intact: -1, total: -1, line: '',
      });
    }

    // Pooled weak-spot & vitals diamond reticles.
    for (let i = 0; i < MAX_WEAK_PINS; i++) {
      const label = span('tg-wk-lbl');
      const el = div('tg-wk', span('tg-wk-dot'), label);
      this.el.append(el);
      const shown = new Shown(el);
      shown.set(false);
      this.pins.push({ shown, spot: new Spot(el), crit: new Flag(el, 'crit'), label: new Label(label) });
    }

    this.measure();
  }

  measure(): void {
    this.halfW = (typeof innerWidth === 'number' ? innerWidth : 1440) / 2;
    this.halfH = (typeof innerHeight === 'number' ? innerHeight : 900) / 2;
  }

  /** Projects `worldPos` to CSS pixels into `px`, `py`. False when it is behind the camera or well off screen. */
  private project(worldPos: THREE.Vector3, cam: THREE.Camera): boolean {
    _proj.copy(worldPos).project(cam);
    // Reject points behind the camera.
    if (_proj.z < -1 || _proj.z > 1) return false;
    const x = (_proj.x + 1) * this.halfW;
    const y = (1 - _proj.y) * this.halfH;
    if (x < -80 || x > this.halfW * 2 + 80 || y < -80 || y > this.halfH * 2 + 80) return false;
    this.px = x;
    this.py = y;
    return true;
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
      this.reticleShown.set(false);
      for (const c of this.cards) c.shown.set(false);
      for (const p of this.pins) p.shown.set(false);
      return;
    }

    // 1. Center visor lock reticle.
    const lock = tag.lockState();
    this.reticleShown.set(lock.active);
    if (lock.active) {
      this.reticleLocked.set(lock.alreadyTagged);
      this.reticleLocking.set(!lock.alreadyTagged && lock.progress > 0);
      const ringQ = Math.round(lock.progress * 200);
      if (ringQ !== this.ringQ) {
        this.ringQ = ringQ;
        this.ringArc.setAttribute('stroke-dashoffset', String(RING_CIRC * (1 - ringQ / 200)));
      }
      this.reticleText.set(lock.targetName
        ? (lock.alreadyTagged ? `TAGGED · ${lock.targetName}` : `LOCKING · ${lock.targetName}`)
        : 'TAG VISOR · AIM AT TARGET');
      const timeQ = Math.round(lock.remaining * 10);
      if (timeQ !== this.timeQ) {
        this.timeQ = timeQ;
        this.reticleTime.set(`${(timeQ / 10).toFixed(1)}s`);
      }
    }

    // 2. Index active scramble states by uid.
    this.scrambleByUid.clear();
    this.vehicleScrambleByUid.clear();
    if (scramble) {
      for (const s of scramble.readScrambled()) (s.targetKind === 'infantry' ? this.scrambleByUid : this.vehicleScrambleByUid).set(s.uid, s);
    }

    // 3. Project tagged enemies & vehicles + their weak-spot reticles.
    const tagged: readonly TaggedInfo[] = tag.readTagged();
    let cardIdx = 0;
    let pinIdx = 0;

    for (let i = 0; i < tagged.length && cardIdx < MAX_TAG_CARDS; i++) {
      const t = tagged[i]!;
      if (!this.project(t.headPos, cam)) continue;

      const slot = this.cards[cardIdx++]!;
      // Enemy and vehicle uids count apart: a scramble is looked up for its own kind only.
      const scr = (t.kind === 'enemy' ? this.scrambleByUid : this.vehicleScrambleByUid).get(t.uid);
      slot.shown.set(true);
      slot.spot.set(this.px, this.py);
      slot.scrambled.set(!!scr);
      slot.downed.set(t.downed && !scr);

      slot.name.set(t.name);
      slot.badge.set(scr ? scr.badge : t.downed ? 'DOWNED · ALIVE' : t.shared ? 'TAG · TEAM' : 'TAGGED');

      if (t.health !== slot.hp || t.maxHealth !== slot.max) {
        slot.hp = t.health;
        slot.max = t.maxHealth;
        const hpPct = Math.max(0, Math.min(100, (t.health / Math.max(1, t.maxHealth)) * 100));
        slot.hpFill.style.width = `${hpPct.toFixed(1)}%`;
        slot.hpText.set(`${t.health}/${t.maxHealth}`);
      }

      // Armour & plate readout.
      const hasArm = t.armor > 0 || t.platesTotal > 0;
      slot.armShown.set(hasArm);
      if (hasArm && (t.armor !== slot.armor || t.platesIntact !== slot.intact || t.platesTotal !== slot.total)) {
        slot.armor = t.armor;
        slot.intact = t.platesIntact;
        slot.total = t.platesTotal;
        const plates = t.platesTotal > 0 ? `${t.kind === 'vehicle' ? 'PARTS' : 'PLATES'} ${t.platesIntact}/${t.platesTotal}` : '';
        slot.arm.set(t.armor > 0 ? (plates ? `ARM ${t.armor} · ${plates}` : `ARM ${t.armor}`) : plates);
      }

      // Unhinged subtitle-only line when scrambled.
      const line = scr && scr.lineRemaining > 0 ? scr.line : '';
      slot.subShown.set(line !== '');
      if (line !== slot.line) {
        slot.line = line;
        if (line) slot.sub.set(`"${line}"`);
      }

      // Weak-spot & vitals reticles.
      for (let w = 0; w < t.weakspots.length && pinIdx < MAX_WEAK_PINS; w++) {
        const wk = t.weakspots[w]!;
        if (!this.project(wk.pos, cam)) continue;
        const pin = this.pins[pinIdx++]!;
        pin.shown.set(true);
        pin.spot.set(this.px, this.py);
        pin.crit.set(wk.critical);
        pin.label.set(wk.label);
      }
    }

    // Hide unused pooled slots.
    for (let i = cardIdx; i < MAX_TAG_CARDS; i++) this.cards[i]!.shown.set(false);
    for (let i = pinIdx; i < MAX_WEAK_PINS; i++) this.pins[i]!.shown.set(false);
  }

  hideAll(): void {
    this.thermalBrackets.hideAll();
    this.reticleShown.set(false);
    for (const c of this.cards) c.shown.set(false);
    for (const p of this.pins) p.shown.set(false);
  }

  reset(): void {
    this.hideAll();
  }
}
