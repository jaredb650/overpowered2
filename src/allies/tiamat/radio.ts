/**
 * Standalone crimson radio box for **TIAMAT** combat barks (`TiamatRadio`).
 *
 * Reuses the exact `Portrait` (`'tiamat'`), `Voice` (`public/audio/voice/<id>.mp3`), `Airtime`,
 * and `.cmd-box.tiamat` styling from `commander.css` / `campaign.css` so TIAMAT's animated horned
 * portrait and booming voice play cleanly in Badlands & Endless War (where `CommanderHud` and
 * `CampaignHud` are absent).
 */
import type { Ctx } from '../../core/contracts';
import { Airtime } from '../../campaign/airtime';
import { div, h, Label, span } from '../../ui/dom';
import { Portrait } from '../../ui/commander/portrait';
import { Voice } from '../../ui/commander/voice';
import type { Hud } from '../../ui/Hud';
import '../../ui/commander/commander.css';
import '../../campaign/campaign.css';
import { TiamatLinePicker, type TiamatLine, type TiamatLineKind } from './lines';

const DEFAULT_COOLDOWN = 7.5;

export class TiamatRadio {
  private readonly box: HTMLElement | null = null;
  private readonly nameLabel: Label | null = null;
  private readonly tagLabel: Label | null = null;
  private readonly textLabel: Label | null = null;
  private readonly face: Portrait | null = null;
  private readonly voice: Voice | null = null;
  private readonly airtime: Airtime | null = null;
  private readonly picker = new TiamatLinePicker();
  private cooldown = 0;

  constructor(private readonly ctx: Ctx) {
    if (typeof document === 'undefined') return;
    const settings = (ctx.hud as unknown as Partial<Hud> | undefined)?.settings;
    if (!settings) return;

    this.voice = new Voice(ctx, settings);
    this.airtime = new Airtime(this.voice);
    this.face = new Portrait('cmd-face');

    const nameEl = span('cmd-name');
    const tagEl = span('cmd-tag');
    const textEl = h('p', 'cmd-text');
    this.nameLabel = new Label(nameEl);
    this.tagLabel = new Label(tagEl);
    this.textLabel = new Label(textEl);
    this.box = div('cmd-box ms-radio tiamat', this.face.el, div('cmd-body', div('cmd-head', nameEl, tagEl), textEl));
    this.box.style.zIndex = '55';

    const host = document.querySelector('#ui .hud') ?? document.getElementById('ui') ?? document.body;
    host.appendChild(this.box);
  }

  /** True while TIAMAT is currently speaking on the radio (drives his physical jaw animation too!). */
  get talking(): boolean {
    return this.airtime?.talking ?? false;
  }

  /** Triggers a voiced TIAMAT bark if not already talking and off cooldown (or `force` for deploy). */
  bark(kind: TiamatLineKind, force = false): TiamatLine | null {
    if (!force && (this.cooldown > 0 || this.airtime?.held)) return null;
    const line = this.picker.pick(kind);
    this.cooldown = kind === 'deploy' ? 4.5 : DEFAULT_COOLDOWN;

    if (this.box && this.face && this.voice && this.airtime && this.nameLabel && this.tagLabel && this.textLabel) {
      this.box.className = `cmd-box ms-radio on bark tiamat ${line.tone}`;
      this.nameLabel.set('TIAMAT');
      this.tagLabel.set('Council Annihilation Engine // Allied Channel');
      this.textLabel.set(line.text);
      this.face.set('tiamat', line.tone);
      this.ctx.audio?.play?.('walkietalkie_fire', { pitch: 0.56, volume: 0.36, unaffectedByTime: true });
      this.voice.say([line.id]);
      this.airtime.begin(line.text, () => {
        // Done callback handled by airtime.up check in update()
      });
    }
    return line;
  }

  update(dt: number): void {
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);
    if (!this.voice || !this.airtime || !this.face || !this.box) return;
    this.voice.update(dt);
    const wasUp = this.airtime.up;
    this.airtime.update(dt);
    if (!wasUp) return;
    this.face.update(dt, this.airtime.talking);
    if (!this.airtime.up) this.box.classList.remove('on');
  }

  hush(): void {
    this.cooldown = 0;
    this.voice?.stop();
    this.airtime?.clear();
    this.box?.classList.remove('on');
  }

  dispose(): void {
    this.hush();
    this.box?.remove();
  }
}
