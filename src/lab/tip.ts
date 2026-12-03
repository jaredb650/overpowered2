/**
 * The cheat panel's hover box: one shared element that shows a control's full label (the buttons are small and cut it off) and,
 * where one was written, what the control does. UI only; nothing here is in a hot path.
 */

export interface TipText {
  title: string;
  body: string;
}

/** What a hover on this node should say, or null if it says nothing. `data-label` wins over the node's own text. */
export function tipText(node: { dataset?: Record<string, string | undefined>; textContent: string | null }): TipText | null {
  const title = (node.dataset?.label ?? node.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (!title) return null;
  return { title, body: node.dataset?.tip ?? '' };
}

/** Top-left of a box `w` by `h` for a cursor at `x`, `y`: right and below it, flipped to the other side at a screen edge, then clamped inside. */
export function placeTip(x: number, y: number, w: number, h: number, vw: number, vh: number, gap = 14, edge = 6): { left: number; top: number } {
  let left = x + gap;
  if (left + w + edge > vw) left = x - gap - w;
  let top = y + gap;
  if (top + h + edge > vh) top = y - gap - h;
  return {
    left: Math.max(edge, Math.min(left, vw - w - edge)),
    top: Math.max(edge, Math.min(top, vh - h - edge)),
  };
}

export const TIP_DELAY_MS = 250;
/** Controls that carry a tip: any button, and the checkbox and slider rows. */
export const TIP_TARGETS = 'button, .lab-check, .lab-slider';

export const TIP_CSS = `
.lab-tip { position: fixed; left: 0; top: 0; max-width: 280px; box-sizing: border-box; padding: 7px 9px; display: none;
  background: #0b1118; color: var(--ink, #eef4f7); border: 1px solid var(--cold, #39e0ff); box-shadow: 0 4px 14px rgba(0, 0, 0, 0.55);
  font: 11px/1.4 var(--mono, ui-monospace, Menlo, monospace); pointer-events: none; z-index: 9100; white-space: normal; }
.lab-tip b { display: block; font-weight: 600; color: var(--cold, #39e0ff); overflow-wrap: anywhere; }
.lab-tip span { display: block; margin-top: 3px; color: var(--steel, #c3d0d9); }
`;

export class LabTip {
  readonly el = document.createElement('div');
  private readonly title = document.createElement('b');
  private readonly body = document.createElement('span');
  private timer = 0;
  private target: Element | null = null;
  private x = 0;
  private y = 0;

  /** `root` is the panel: the box follows hovers inside it and goes when the panel does. */
  constructor(private readonly root: HTMLElement) {
    this.el.className = 'lab-tip';
    this.el.setAttribute('role', 'tooltip');
    this.el.append(this.title, this.body);
    document.body.appendChild(this.el);
    // A scroll or a click hides the box with the mouse still on the control, so a move re-arms it; a move over one control does nothing more.
    const aim = (e: MouseEvent) => {
      this.x = e.clientX;
      this.y = e.clientY;
      const hit = e.target instanceof Element ? e.target.closest(TIP_TARGETS) : null;
      const next = hit && root.contains(hit) ? hit : null;
      if (next === this.target) return;
      this.hide();
      this.target = next;
      if (next) this.timer = window.setTimeout(() => this.show(), TIP_DELAY_MS);
    };
    root.addEventListener('mouseover', aim);
    root.addEventListener('mousemove', aim);
    root.addEventListener('mouseleave', () => this.hide());
    root.addEventListener('mousedown', () => this.hide());
    root.addEventListener('scroll', () => this.hide());
    window.addEventListener('blur', () => this.hide());
  }

  private show(): void {
    this.timer = 0;
    if (!this.target || !this.target.isConnected) return;
    const text = tipText(this.target as HTMLElement);
    if (!text) return;
    this.title.textContent = text.title;
    this.body.textContent = text.body;
    this.body.style.display = text.body ? 'block' : 'none';
    this.el.style.display = 'block';
    const at = placeTip(this.x, this.y, this.el.offsetWidth, this.el.offsetHeight, window.innerWidth, window.innerHeight);
    this.el.style.left = `${at.left}px`;
    this.el.style.top = `${at.top}px`;
  }

  hide(): void {
    if (this.timer) window.clearTimeout(this.timer);
    this.timer = 0;
    this.target = null;
    this.el.style.display = 'none';
  }
}
