import type { Action, Ctx } from '../../core/contracts';
import { markRetrainingSeen } from '../../contracts/firstLaunch';
import { div, h, span } from '../../ui/dom';
import type { Hud } from '../../ui/Hud';
import type { Nav, NavItem } from '../../ui/screens/nav';
import type { CampaignHud } from '../hud';
import { CHAPTERS, COURSE, lesson, type Drill } from './course';
import { trials, trialSite, type Trial } from './manual';
import './meridian.css';

const RECORD = 'op2.meridian.v1';
const number = (n: number) => String(n).padStart(2, '0');

/** Never suggest Ctrl+W in a browser when the alternate slide key is available. */
export function key(ctx: Ctx, action: Action): string {
  const codes = ctx.input.bindingsFor?.(action);
  if (action === 'slide' && codes?.[0]?.startsWith('Control') && codes.includes('KeyC')) return 'C';
  return ctx.input.labelFor(action) || 'Unbound';
}

export class TrainingPanel {
  private readonly passed = new Set<string>();
  private readonly chapter = span('mr-label');
  private readonly count = span('mr-count');
  private readonly title = h('strong');
  private readonly help = div('mr-help');
  private readonly action = div('mr-action');
  private readonly track = div('mr-track');
  private readonly foot = div('mr-foot');
  private readonly el = div('mr-card', div('mr-head', this.chapter, this.count), this.track, this.title, this.action, this.help, this.foot);
  private current: Drill = COURSE[0];
  private next?: string;
  private bookmark: Drill = COURSE[0];
  private selected?: Trial;
  get trial(): Trial | undefined { return this.selected; }
  private overlay?: HTMLElement;
  private override = '';

  constructor(private readonly ctx: Ctx, ui: CampaignHud) {
    ui.el.classList.add('mr-training');
    ui.el.append(this.el);
    ui.objectiveList.hidden = true;
    try {
      const save = JSON.parse(localStorage.getItem(RECORD) ?? 'null');
      if (Array.isArray(save?.passed)) for (const id of save.passed) if (lesson(id)) this.passed.add(id);
      this.bookmark = lesson(save?.at) ?? COURSE[0];
    } catch { /* Volatile progress on storage-restricted browsers. */ }
    ctx.events.on('game:state', e => {
      if (e.to !== 'paused') this.close();
      if (e.to === 'menu') this.selected = undefined;
      if (e.to === 'playing') this.refresh();
    });
  }

  start(request?: string): string {
    const at = lesson(this.next ?? request ?? '') ?? this.bookmark;
    this.next = undefined;
    return at.id;
  }

  enter(d: Drill): void {
    this.current = d;
    this.override = '';
    this.el.classList.remove('mr-passed');
    if (this.selected) {
      this.chapter.textContent = this.selected.section;
      this.count.textContent = 'FREE';
      this.track.replaceChildren();
      this.title.textContent = d.title;
      this.help.hidden = true;
      this.el.hidden = false;
      this.refresh();
      return;
    }
    this.bookmark = d;
    const group = COURSE.filter(row => row.chapter === d.chapter);
    const i = group.indexOf(d);
    this.chapter.textContent = `${number(d.chapter + 1)}   /   ${CHAPTERS[d.chapter]}`;
    this.count.textContent = `${i + 1} / ${group.length}`;
    this.track.replaceChildren(...group.map(row => span(row === d ? 'now' : this.passed.has(row.id) ? 'pass' : '')));
    this.title.textContent = d.title;
    this.help.hidden = true;
    this.el.hidden = false;
    this.refresh();
    this.save(d.id);
  }

  private save(at: string | null): void {
    markRetrainingSeen(at);
    try { localStorage.setItem(RECORD, JSON.stringify({ at, passed: [...this.passed] })); } catch { /* Optional. */ }
  }

  confirm(): void {
    this.el.classList.add('mr-passed');
    this.count.textContent = '✓ PASSED';
  }

  pass(): void { this.passed.add(this.current.id); }

  finish(): void {
    this.pass();
    this.bookmark = COURSE[0];
    this.save(null);
  }

  hide(): void { this.el.hidden = true; }

  private keys(text: string): (string | HTMLElement)[] {
    return text.split(/\{(\w+)\}/).map((word, i) => i % 2 ? h('kbd', '', key(this.ctx, word as Action)) : word);
  }

  private refresh(): void {
    this.action.replaceChildren(...this.keys(this.override || this.current.instruction));
    this.help.replaceChildren(...this.keys(this.current.tip));
    this.foot.replaceChildren(...this.keys(this.selected ? '{pause}   Return to course  /  Trials' : '{pause}   Course index  /  Trials  /  Skip'));
  }

  coach(text = ''): void {
    if (this.override === text) return;
    this.override = text;
    this.refresh();
  }

  reveal(): void { this.help.hidden = false; }

  private select(d: Drill, trial?: Trial): void {
    this.selected = trial;
    this.close();
    this.next = d.id;
    (this.ctx.hud as Hud).startRun();
  }

  skip(): void {
    if (this.selected) return this.select(this.bookmark);
    const next = COURSE[COURSE.indexOf(this.current) + 1];
    if (next) this.select(next);
    else (this.ctx.hud as Hud).quitToMenu();
  }

  private close(): void {
    this.overlay?.remove();
    this.overlay = undefined;
  }

  /** The pause menu owns input and pointer lock throughout. The same controls work with arrows, WASD or mouse. */
  open(parent: HTMLElement, nav: Nav, back: () => void, manual = false): void {
    this.close();
    const list = div('mr-list');
    const detail = div('mr-detail');
    const leave = () => { this.close(); back(); };
    const buttons: NavItem[] = [];
    const row = (label: string, run: () => void): NavItem => {
      const el = h('button', '', label);
      el.type = 'button';
      el.tabIndex = -1;
      const item = { el, activate: run };
      buttons.push(item);
      return item;
    };
    const toggle = row(manual ? 'Course index' : 'Field manual & trials', () => this.open(parent, nav, back, !manual));
    const close = row('Back to pause', leave);
    const overlay = div('mr-index',
      div('mr-heading', div('', span('mr-label', 'Bureau of Societal Compliance  /  Meridian'), h('h2', '', manual ? 'Field manual & trials' : 'Course index')),
        span('mr-count', `${this.passed.size} / ${COURSE.length} passed`), toggle.el, close.el),
      div('mr-columns', list, detail),
      div('mr-foot', '↑ ↓   Browse      /      ← →   Section      /      Enter   Select      /      Esc   Back'));
    parent.append(overlay);
    this.overlay = overlay;
    let selected = 2;
    const sections: number[] = [];
    let section = '';
    const add = (title: string, group: string, label: string, action: string, help: string, prompt: string, run: () => void) => {
      if (group !== section) {
        section = group;
        sections.push(buttons.length);
        list.append(div('mr-section', group));
      }
      const item = row(title, run);
      item.el.prepend(span('mr-check', label));
      item.el.classList.toggle('completed', label === '✓');
      item.hover = true;
      item.focused = () => {
        detail.replaceChildren(span('mr-label', group), h('h3', '', title),
          div('mr-action', ...this.keys(action)), div('mr-help', ...this.keys(help)), div('mr-foot', prompt));
      };
      list.append(item.el);
    };
    if (manual) {
      for (const t of trials()) {
        if (t.section === this.selected?.section && t.title === this.selected.title) selected = buttons.length;
        const related = t.related && lesson(t.related);
        add(t.title, t.section, related ? '↗' : '▶', t.action, t.tip,
          related ? 'Enter  /  Go to ' + related.title : 'Enter  /  Try it now  ·  Your course progress is saved',
          () => related ? this.select(related) : this.select(trialSite(t), t));
      }
    } else {
      for (const [i, d] of COURSE.entries()) {
        if (d === this.bookmark) selected = buttons.length;
        add(d.title, number(d.chapter + 1) + '  /  ' + CHAPTERS[d.chapter], this.passed.has(d.id) ? '✓' : d === this.bookmark ? '▸' : number(i + 1),
          d.instruction, d.tip, d === this.current ? 'Enter  /  Restart this drill' : 'Enter  /  Jump to this drill', () => this.select(d));
      }
    }
    const jump = (to: number) => {
      nav.focus(to);
      buttons[to]!.el.scrollIntoView({ block: 'center' });
    };
    nav.left = () => jump([...sections].reverse().find(i => i < nav.index) ?? 0);
    nav.right = () => jump(sections.find(i => i > nav.index) ?? 0);
    nav.back = leave;
    nav.set(buttons, selected);
    buttons[selected]!.focused?.();
    buttons[selected]!.el.scrollIntoView({ block: 'center' });
  }
}
