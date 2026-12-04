/**
 * Wave plate and the score. The score counts up on digit strips that move by transform, and a strip only ever rests on
 * a whole digit. A wheel caught between two digits is a real odometer's look, but at this size, and with the low
 * wheels always mid-turn while points pour in, it read as corrupted text. Motion comes from the digits changing.
 */
import { ACTIVE } from '../../contracts/select';
import { damp } from '../../core/math';
import { isOvertimeRound } from '../../progression/overtime';
import type { ContractId } from '../../contracts/data';
import { FIRST_OT_ROUND } from '../../enemies/outpost/overtime/plan';
import { Flag, Label, Num, Shown, div, span } from '../dom';
import type { HudState } from '../state';

const WHEELS = 8;
const ROLL_RATE = 11;
/** What the record line holds while it reads 'custom rules'. No score is negative. */
const CUSTOM = -2;

export class Odometer {
  readonly el: HTMLElement;
  private wheels: HTMLElement[] = [];
  private cells: Flag[] = [];
  private shown: number[] = [];
  private value = 0;
  private target = 0;
  private lit = 0;
  private rolling: Flag;

  constructor(cls = '') {
    this.el = div(`odo ${cls}`);
    for (let i = WHEELS - 1; i >= 0; i--) {
      const strip = div('odo-strip');
      for (let d = 0; d < 10; d++) strip.append(span('', String(d)));
      const cell = div(i % 3 === 0 && i > 0 ? 'odo-cell sep' : 'odo-cell', strip);
      this.el.append(cell);
      this.wheels[i] = strip;
      this.cells[i] = new Flag(cell, 'dim');
      this.shown[i] = -1;
    }
    this.rolling = new Flag(this.el, 'rolling');
  }

  set(score: number): void {
    this.target = Math.max(0, Math.floor(score));
  }

  snap(score: number): void {
    this.target = this.value = Math.max(0, Math.floor(score));
    this.write();
  }

  update(dt: number): void {
    const moving = this.value !== this.target;
    if (moving) {
      this.value = damp(this.value, this.target, ROLL_RATE, dt);
      if (Math.abs(this.target - this.value) < 0.5) this.value = this.target;
      this.write();
    }
    this.lit = moving ? 0.22 : this.lit - dt;
    this.rolling.set(this.lit > 0);
  }

  private write(): void {
    const v = Math.floor(this.value);
    let place = 1;
    let significant = 1;
    for (let i = 0; i < WHEELS; i++) {
      const digit = Math.floor(v / place) % 10;
      if (digit !== this.shown[i]) {
        this.shown[i] = digit;
        this.wheels[i]!.style.transform = `translate3d(0,${-digit * 10}%,0)`;
      }
      if (v >= place) significant = i + 1;
      place *= 10;
    }
    for (let i = 0; i < WHEELS; i++) this.cells[i]!.set(i >= significant);
  }
}

/**
 * The plate's number and its word. Between waves it shows what is coming, which also means no run ever reads wave 0. Endless
 * Humans' Overtime counts rounds, as its banner does, from round 11 on; rounds 1 to 10 stay waves. Until Overtime is accepted
 * (`overtime`, or a dev jump into it), the break after round 10 keeps reading wave 10: the handover must not give away the form's
 * answer, and the player may yet clock out.
 */
export function plate(contract: ContractId, wave: number, between: boolean, overtime: boolean): { n: number; word: 'wave' | 'round' } {
  const next = between ? wave + 1 : wave;
  if (!isOvertimeRound(contract, next)) return { n: next, word: 'wave' };
  if (overtime) return { n: next, word: 'round' };
  // Not accepted: the run is still the Commander's. A dev jump past round 10 without Overtime keeps its plain wave number.
  return { n: next === FIRST_OT_ROUND && between ? wave : next, word: 'wave' };
}

export class Tally {
  readonly el: HTMLElement;
  private odo = new Odometer();
  private wave: Num;
  private waveTag: Label;
  private left: Num;
  private leftTag: Label;
  private high: Label;
  private highShown = -1;
  private beat: Flag;
  private leftRow: Shown;
  private waveBox: Shown;
  private intermission: Flag;

  constructor() {
    const wave = span('tl-wave-n');
    const waveTag = span('tl-wave-t', 'wave');
    const left = span('tl-left-n');
    const tag = span('tl-left-t');
    const high = span('tl-high');
    const leftRow = div('tl-left', left, tag);
    const waveBox = div('tl-wave', waveTag, wave);
    this.el = div('tally',
      div('tl-top',
        waveBox,
        leftRow,
      ),
      this.odo.el,
      high,
    );
    this.wave = new Num(wave);
    this.waveTag = new Label(waveTag);
    this.left = new Num(left);
    this.leftTag = new Label(tag);
    this.high = new Label(high);
    this.leftRow = new Shown(leftRow, 'flex');
    this.waveBox = new Shown(waveBox, 'flex');
    this.beat = new Flag(this.el, 'beat');
    this.intermission = new Flag(this.el, 'intermission');
    this.odo.snap(0);
  }

  /** The wave box and its countdown, off while there are no waves to count (The Sandbox before Wave Control starts them). */
  showWaves(on: boolean): void {
    this.waveBox.set(on);
    if (!on) this.leftRow.set(false);
  }

  /** `overtime`: Endless Humans' Overtime has been accepted on this run (the HUD's own record of it). */
  update(s: HudState, dt: number, overtime = false): void {
    const between = s.phase === 'intermission';
    const face = plate(ACTIVE.def.id, s.wave, between, overtime);
    this.wave.set(face.n);
    this.waveTag.set(face.word);
    this.intermission.set(between);
    if (between) {
      const secs = Math.ceil(s.nextWaveIn);
      this.left.set(secs);
      this.leftTag.set('seconds');
      this.leftRow.set(secs > 0);
    } else {
      this.left.set(s.remaining);
      this.leftTag.set('left');
      this.leftRow.set(true);
    }

    this.odo.set(s.score);
    this.odo.update(dt);

    // A run on custom rules is unranked: it is never measured against the record.
    const beating = !s.customRules && s.highScore > 0 && s.score > s.highScore;
    this.beat.set(beating);
    const shown = s.customRules ? CUSTOM : beating ? s.score : s.highScore;
    if (shown !== this.highShown) {
      this.highShown = shown;
      this.high.set(s.customRules ? 'unranked' : beating ? 'new high' : `high ${s.highScore.toLocaleString('en-US')}`);
    }
  }

  reset(): void {
    this.odo.snap(0);
    this.highShown = -1;
  }
}
