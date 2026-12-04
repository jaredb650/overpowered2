/**
 * The Council's Notice of Extension: Endless Humans' Overtime form, over the paused run after the handover on round 10
 * (ui/commander/overtime.ts has the words and the rules). Two answers and no way past it: Esc does nothing here.
 *
 * It wears the mission notice's own type and colours (`.nt` in screens.css) laid out as a Council document: the office and the
 * form number along the top, numbered clauses, a stamp, the answers as boxes to tick, the small print at the foot. Its own rules
 * are in ui/commander/overtime.css.
 */
import { COUNCIL_OFFICE } from '../../contracts/data';
import { OVERTIME_TEXT } from '../commander/overtime';
import { div, h, span } from '../dom';
import type { Hud } from '../Hud';
import type { Nav, NavItem } from './nav';
import { menuButton } from './parts';
import '../commander/overtime.css';

/** The form's furniture: the stamp across its head and the line over the answers. Words of the layout, not of the script. */
const STAMP = 'Objection lodged';
const ANSWER_LABEL = 'Contractor\'s answer (one only)';
import type { Screen } from './Screens';

export class OvertimeForm implements Screen {
  readonly el: HTMLElement;
  private readonly items: NavItem[];

  constructor(private readonly hud: Hud) {
    const f = OVERTIME_TEXT.form;
    this.items = [
      menuButton(f.accept, () => this.hud.answerOvertime(true)),
      menuButton(f.clockOut, () => this.hud.answerOvertime(false)),
    ];
    this.el = div('scr scr-overtime',
      div('nt ot-form',
        div('ot-top', span('nt-office', COUNCIL_OFFICE), span('nt-ref', f.ref)),
        div('nt-head ot-head', span('nt-title', f.title), div('ot-stamp', STAMP)),
        h('ol', 'ot-clauses', ...f.body.map(line => h('li', 'nt-p', line))),
        div('ot-label', ANSWER_LABEL),
        div('mm-list ot-answers', ...this.items.map(i => i.el)),
        div('nt-foot ot-foot', f.foot),
      ),
    );
  }

  open(nav: Nav): void {
    nav.set(this.items);
    // There is no backing out of a form. It is answered.
    nav.back = null;
    nav.left = nav.right = null;
  }
}
