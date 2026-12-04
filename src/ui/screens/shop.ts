/**
 * Outpost Defense's buy menu (contracts/defense), on the settings sheet's rail and rows. One shop at a time, opened at its
 * counter with E. The run waits under it. Every row shows what it sells (the gun's silhouette, the troop, the call-in, the kit),
 * says its price, and a row that cannot be bought says why instead of what it is. Inside each section the rows are in the shops'
 * order (order.ts): what can be bought now, then what wants more credits, then the rest, each by name. Enter or a click asks
 * (confirm.ts), and Enter again or Buy buys; Esc, E or Close goes back to the fight.
 */
import type { Ctx } from '../../core/contracts';
import { SHOPS, type ShopId } from '../../contracts/defense/data';
import { implantColor } from '../../progression/data';
import { CLASS_NAMES, IMPLANTS } from '../../progression/implants';
import type { Offer } from '../../contracts/defense/economy';
import {
  AMMO_ICON, GATE_ICON, GRENADE_ICON, MORTAR_ICON, MOUNT_ICON, REBUILD_ICON, STIM_ICON, WALL_ICON, callInIcon, troopIcon, weaponIcon,
} from '../icons';
import { Label, div, markup, span } from '../dom';
import type { Hud } from '../Hud';
import type { Nav, NavItem } from './nav';
import { ConfirmBox } from './confirm';
import { byStanding, standing } from './order';
import { menuButton } from './parts';
import type { Screen } from './Screens';

const credits = (n: number): string => n.toLocaleString('en-US');

/** The picture for a row: its class (w a gun side-on, t a man, s square) and the svg, with a box of rounds over a gun for its ammunition. */
function offerIcon(o: Offer): HTMLElement {
  const a = o.act;
  const cell = (cls: string, ...svgs: string[]) => span(`sp-ico ${cls}`, ...svgs.map(x => markup(x)));
  switch (a.kind) {
    case 'weapon': return cell('w', weaponIcon(a.id));
    case 'ammo': return cell('w', weaponIcon(a.id), AMMO_ICON);
    case 'grenade': return cell('g', GRENADE_ICON);
    case 'refill': return cell('s', AMMO_ICON);
    case 'ally': return cell('t', troopIcon(a.type));
    case 'mortar': return cell('s', MORTAR_ICON);
    case 'callin': return cell('s', callInIcon(a.id));
    case 'mount': return cell('s', MOUNT_ICON);
    case 'repair': return cell('s', o.label.startsWith('Gate') ? GATE_ICON : WALL_ICON);
    case 'stim': return cell('s', STIM_ICON);
    case 'rebuild': return cell('s', REBUILD_ICON);
    // An implant: its class in its colour, as the Crucible's procurement shows it.
    case 'implant': {
      const c = span('sp-ico s sp-cls', CLASS_NAMES[IMPLANTS[a.id].class]);
      c.style.color = implantColor(a.id);
      return c;
    }
    case 'slot': return span('sp-ico s sp-cls', 'Slot');
    case 'upgrade': return span('sp-ico s sp-cls', 'Mk+');
  }
}

/** A row: what it is as a picture, its name, what it is or why not, price. */
function offerRow(o: Offer, buy: () => void): NavItem {
  const el = div('row sp-row sp-irow', offerIcon(o), span('row-k', o.label), span('sp-detail', o.why ?? o.detail), span('row-v', o.price > 0 ? credits(o.price) : ''));
  el.classList.toggle('off', o.why !== null);
  el.classList.toggle('poor', standing(o.why) === 1);
  return { el, activate: buy };
}

export class ShopScreen implements Screen {
  readonly el: HTMLElement;
  shop: ShopId = 'armoury';
  private nav: Nav | null = null;
  private body: HTMLElement;
  private title: Label;
  private blurb: Label;
  private wallet: Label;
  private phase: Label;
  private note: Label;
  private close: NavItem;
  private readonly confirm: ConfirmBox;

  constructor(private readonly ctx: Ctx, private readonly hud: Hud) {
    this.confirm = new ConfirmBox(id => this.ctx.audio.play?.(id));
    const title = span('sh-title');
    const blurb = span('rl-hint');
    const wallet = span('rl-state-k');
    const phase = span('rl-state-v');
    const note = span('set-note');
    this.close = menuButton('Close', () => this.leave(true));
    this.close.el.classList.add('mi-small');
    this.body = div('gd-panel sp-panel');
    this.el = div('scr scr-sheet scr-shop',
      div('sh-side', title, blurb, div('rl-state sp-wallet', span('rl-plan-k', 'Credits'), wallet, phase), div('fill'), note, this.close.el),
      div('sh-body', this.body),
      this.confirm.el,
    );
    this.title = new Label(title);
    this.blurb = new Label(blurb);
    this.wallet = new Label(wallet);
    this.phase = new Label(phase);
    this.note = new Label(note);
    // E is the counter's key, so it shuts the menu too.
    addEventListener('keydown', e => {
      if (this.hud.screens.name === 'shop' && e.code === 'KeyE' && !e.repeat) this.leave(true);
    });
    this.ctx.events.on('shop:refresh', () => {
      if (this.hud.screens.name !== 'shop') return;
      this.confirm.close();
      this.refresh(this.nav?.index ?? 0);
    });
  }

  private refresh(keep: number): void {
    const defense = this.ctx.contracts.defense;
    if (!defense) return;
    // The sections stay in the economy's order; inside each, the shops' order.
    const raw = defense.offers(this.shop);
    const sections = [...new Set(raw.map(o => o.section))];
    const list = sections.flatMap(sec => byStanding(raw.filter(o => o.section === sec),
      o => ({ standing: standing(o.why), kind: 0, group: '', name: o.label })));
    const items: NavItem[] = [];
    const kids: HTMLElement[] = [];
    let section = '';
    for (const o of list) {
      if (o.section !== section) {
        section = o.section;
        kids.push(span('gd-h', section));
      }
      const item = offerRow(o, () => this.choose(o));
      items.push(item);
      kids.push(item.el);
    }
    this.body.replaceChildren(div('set-list', ...kids));
    items.push(this.close);
    this.wallet.set(credits(defense.credits));
    const waves = defense.waves;
    this.phase.set(defense.inBreak
      ? `Break: wave ${waves.wave + 1} in ${Math.max(0, Math.ceil(waves.nextWaveIn))} s. Weapons on sale.`
      : `Wave ${waves.wave} under way. Weapons wait for the break.`);
    this.nav?.set(items, Math.min(keep, items.length - 1));
  }

  /** A row that costs credits and can be bought asks first; anything else goes straight to `buy`, which says why not. */
  private choose(o: Offer): void {
    if (o.why !== null || o.price <= 0) {
      this.buy(o);
      return;
    }
    this.ctx.audio.play?.('ui_click');
    this.confirm.ask({ what: o.label, price: `${credits(o.price)} credits`, yes: () => this.buy(o) });
  }

  private buy(o: Offer): void {
    const defense = this.ctx.contracts.defense;
    if (!defense) return;
    const why = defense.buy(this.shop, o.act);
    if (why) {
      this.note.set(why);
      this.ctx.audio.play?.('ui_error');
    } else {
      this.note.set(`Bought: ${o.label}`);
      this.ctx.audio.play?.('ui_confirm');
    }
    this.refresh(this.nav?.index ?? 0);
  }

  private leave(fromGesture = false): void {
    if (!this.hud.resume(fromGesture)) this.note.set('The browser wants a key or a click: press Enter on Close.');
  }

  closed(): void {
    this.confirm.close();
  }

  open(nav: Nav): void {
    this.nav = nav;
    const def = SHOPS[this.shop];
    this.title.set(def.name);
    this.blurb.set(def.blurb);
    this.note.set('');
    nav.back = () => this.leave(false);
    nav.left = nav.right = null;
    this.refresh(0);
  }
}
