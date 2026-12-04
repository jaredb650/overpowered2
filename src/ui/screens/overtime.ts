/**
 * The Council's Notice of Extension: Endless Humans' Overtime form, over the paused run after the handover on round 10
 * (ui/commander/overtime.ts has the words and the rules). Two answers and no way past it: Esc does nothing here.
 *
 * Plain on purpose. It wears the mission notice's own type and colours (`.nt` in screens.css); the look piece restyles it.
 */
import { COUNCIL_OFFICE } from '../../contracts/data';
import { OVERTIME_TEXT } from '../commander/overtime';
import { div, h, span } from '../dom';
import type { Hud } from '../Hud';
import type { Nav, NavItem } from './nav';
import { menuButton } from './parts';
import type { Screen } from './Screens';

export function overtimeNotice(answers: readonly HTMLElement[], clock?: HTMLElement): HTMLElement {
  const f = OVERTIME_TEXT.form;
  const notice = div('nt ot-form',
    span('nt-office', COUNCIL_OFFICE),
    div('nt-head', span('nt-title', f.title), span('nt-ref', f.ref)),
    ...f.body.map(line => h('p', 'nt-p', line)),
  );
  if (answers.length) notice.append(div('mm-list ot-answers', ...answers));
  notice.append(div('nt-foot', f.foot));
  if (clock) notice.append(clock);
  return notice;
}

export class OvertimeForm implements Screen {
  readonly el: HTMLElement;
  private readonly items: NavItem[];

  constructor(private readonly hud: Hud) {
    const f = OVERTIME_TEXT.form;
    this.items = [
      menuButton(f.accept, () => this.hud.answerOvertime(true)),
      menuButton(f.clockOut, () => this.hud.answerOvertime(false)),
    ];
    this.el = div('scr scr-overtime', overtimeNotice(this.items.map(i => i.el)));
  }

  open(nav: Nav): void {
    nav.set(this.items);
    // There is no backing out of a form. It is answered.
    nav.back = null;
    nav.left = nav.right = null;
  }
}
