/** Boss bar. Reads whichever live enemy is flagged a boss. Titan limbs are its phases, so they get pips. Multi-segment bosses (Provost Marshal) show named segments. */
import type { GoreRegion } from '../../characters/rig';
import type { BossSegmentState, EnemyInstance } from '../../core/gameplay';
import { clamp, damp } from '../../core/math';
import { Flag, Label, Meter, Shown, div, span } from '../dom';
import { ENEMY_NAMES } from '../data';
import type { HudState, OvertimeBossHud, OvertimeBossPip } from '../state';

const LIMBS: readonly { label: string; regions: readonly GoreRegion[] }[] = [
  { label: 'L arm', regions: ['armL', 'forearmL'] },
  { label: 'R arm', regions: ['armR', 'forearmR'] },
  { label: 'L leg', regions: ['legL', 'shinL'] },
  { label: 'R leg', regions: ['legR', 'shinR'] },
];

interface CustomPip {
  el: HTMLElement;
  label: Label;
  gone: Flag;
  dmg: Flag;
}

interface SegView {
  root: HTMLElement;
  label: Label;
  fill: Meter;
  lag: Meter;
  active: Flag;
  broken: Flag;
  pale: Flag;
  lagValue: number;
}

export class BossBar {
  readonly el: HTMLElement;
  private name: Label;
  private fill: Meter;
  private lag: Meter;
  private armor: Meter;
  private barShown: Shown;
  private segsEl: HTMLElement;
  private segsShown: Shown;
  private segViews: SegView[] = [];
  private visible: Shown;
  private compact: Flag;
  private limbsRow: Shown;
  private limbs: Flag[] = [];
  private customRow: Shown;
  private customEl: HTMLElement;
  private customPips: CustomPip[] = [];
  private lagValue = 1;
  private target: EnemyInstance | null = null;
  private otId: string | null = null;
  private clock = 0;

  constructor() {
    const name = span('bs-name');
    const fill = div('bs-fill');
    const lag = div('bs-lag');
    const armor = div('bs-armor');
    const limbs = div('bs-limbs');
    for (const limb of LIMBS) {
      const pip = span('bs-limb', limb.label);
      limbs.append(pip);
      this.limbs.push(new Flag(pip, 'gone'));
    }
    const custom = div('bs-limbs');
    const bar = div('bs-bar', div('bs-back'), lag, fill, armor);
    this.segsEl = div('bs-segs');
    this.el = div('boss',
      div('bs-head', name, limbs, custom),
      bar,
      this.segsEl,
    );
    this.name = new Label(name);
    this.fill = new Meter(fill);
    this.lag = new Meter(lag);
    this.armor = new Meter(armor);
    this.barShown = new Shown(bar, 'block');
    this.segsShown = new Shown(this.segsEl, 'flex');
    this.visible = new Shown(this.el, 'block');
    this.compact = new Flag(this.el, 'compact');
    this.limbsRow = new Shown(limbs, 'flex');
    this.customEl = custom;
    this.customRow = new Shown(custom, 'flex');
    this.customRow.set(false);
  }

  private ensureSegments(count: number): void {
    while (this.segViews.length < count) {
      const lbl = span('bs-seg-label');
      const segLag = div('bs-lag');
      const segFill = div('bs-fill');
      const track = div('bs-seg-track', div('bs-back'), segLag, segFill);
      const root = div('bs-seg', lbl, track);
      this.segsEl.append(root);
      this.segViews.push({
        root,
        label: new Label(lbl),
        fill: new Meter(segFill),
        lag: new Meter(segLag),
        active: new Flag(root, 'active'),
        broken: new Flag(root, 'broken'),
        pale: new Flag(root, 'pale'),
        lagValue: 1,
      });
    }
    for (let i = 0; i < this.segViews.length; i++) {
      this.segViews[i]!.root.style.display = i < count ? '' : 'none';
    }
  }

  private updateSegments(segs: readonly BossSegmentState[], dt: number): void {
    this.ensureSegments(segs.length);
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i]!;
      const v = this.segViews[i]!;
      v.label.set(s.label);
      const frac = clamp(s.fill);
      v.fill.set(frac);
      v.lagValue = frac >= v.lagValue ? frac : damp(v.lagValue, frac, 3.5, dt);
      v.lag.set(v.lagValue);
      v.active.set(s.active);
      v.broken.set(s.broken);
      v.pale.set(s.pale === true);
    }
  }

  private pick(s: HudState): EnemyInstance | null {
    if (this.target?.alive && this.target.isBoss) return this.target;
    for (const e of s.enemies) if (e.isBoss && e.alive) return e;
    return null;
  }

  private syncCustomPips(pips: readonly OvertimeBossPip[]): void {
    while (this.customPips.length < pips.length) {
      const pip = span('bs-limb');
      this.customEl.append(pip);
      this.customPips.push({
        el: pip,
        label: new Label(pip),
        gone: new Flag(pip, 'gone'),
        dmg: new Flag(pip, 'dmg'),
      });
    }
    for (let i = 0; i < this.customPips.length; i++) {
      const slot = this.customPips[i]!;
      if (i >= pips.length) {
        slot.el.style.display = 'none';
        continue;
      }
      slot.el.style.display = '';
      const p = pips[i]!;
      slot.label.set(p.stage ? `${p.label} ${p.stage}` : p.label);
      slot.gone.set(p.broken);
      slot.dmg.set(!p.broken && p.health < p.maxHealth);
    }
  }

  private updateOvertime(ot: OvertimeBossHud, dt: number): void {
    this.target = null;
    if (ot.id !== this.otId) {
      this.otId = ot.id;
      this.lagValue = 1;
    }
    this.visible.set(true);
    this.compact.set(ot.compact === true);
    this.name.set(ot.name);
    this.limbsRow.set(false);
    this.barShown.set(true);
    this.segsShown.set(false);
    const hasPips = ot.pips.length > 0;
    this.customRow.set(hasPips);
    if (hasPips) this.syncCustomPips(ot.pips);

    const frac = clamp(ot.health / Math.max(1, ot.maxHealth));
    this.fill.set(frac);
    this.lagValue = frac >= this.lagValue ? frac : damp(this.lagValue, frac, 3.5, dt);
    this.lag.set(this.lagValue);
    this.armor.set((ot.armor ?? 0) / Math.max(1, ot.maxHealth));
  }

  update(s: HudState, dt: number): void {
    const ot = s.overtimeBoss;
    if (ot) {
      this.updateOvertime(ot, dt);
      return;
    }
    if (this.otId !== null) {
      this.otId = null;
      this.compact.set(false);
      this.customRow.set(false);
    }

    const boss = this.pick(s);
    if (boss !== this.target) {
      this.target = boss;
      this.lagValue = 1;
      for (const v of this.segViews) v.lagValue = 1;
      if (boss) {
        this.name.set(boss.displayName ?? ENEMY_NAMES[boss.id] ?? boss.id);
        this.limbsRow.set(boss.id === 'titan');
      }
    }
    this.visible.set(boss !== null);
    if (!boss) return;

    this.name.set(boss.displayName ?? ENEMY_NAMES[boss.id] ?? boss.id);
    const segs = boss.bossSegments;
    const hasSegs = Array.isArray(segs) && segs.length > 0;
    this.barShown.set(!hasSegs);
    this.segsShown.set(hasSegs);
    if (hasSegs) {
      this.updateSegments(segs, dt);
    } else {
      const frac = clamp(boss.health / Math.max(1, boss.maxHealth));
      this.fill.set(frac);
      this.lagValue = frac >= this.lagValue ? frac : damp(this.lagValue, frac, 3.5, dt);
      this.lag.set(this.lagValue);
      this.armor.set(boss.armor / Math.max(1, boss.maxHealth));
    }

    this.clock -= dt;
    if (this.clock > 0 || boss.id !== 'titan') return;
    this.clock = 0.15;
    const severed = boss.char?.severed;
    if (!severed?.has) return;
    for (let i = 0; i < LIMBS.length; i++) {
      const regions = LIMBS[i]!.regions;
      this.limbs[i]!.set(severed.has(regions[0]!) || severed.has(regions[1]!));
    }
  }

  reset(): void {
    this.target = null;
    this.otId = null;
    this.compact.set(false);
    this.customRow.set(false);
    this.barShown.set(true);
    this.segsShown.set(false);
    this.visible.set(false);
  }
}
