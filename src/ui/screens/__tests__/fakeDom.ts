class FakeText {
  parent: FakeElement | null = null;
  constructor(public data: string) {}
}

export type Listener = (event: Record<string, unknown>) => void;

export class FakeElement {
  readonly tagName: string;
  parent: FakeElement | null = null;
  kids: (FakeElement | FakeText)[] = [];
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  value = '';
  type = '';
  placeholder = '';
  maxLength = -1;
  spellcheck = true;
  /** Times it was put into, or taken out of, a parent. A real field loses the cursor each time. */
  moves = 0;
  private readonly attrs = new Map<string, string>();
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }

  get className(): string {
    return this.attrs.get('class') ?? '';
  }
  set className(value: string) {
    this.attrs.set('class', value);
  }

  get classList() {
    const names = (): string[] => this.className.split(/\s+/).filter(Boolean);
    const put = (list: string[]): void => { this.className = list.join(' '); };
    return {
      contains: (name: string): boolean => names().includes(name),
      add: (name: string): void => { if (!names().includes(name)) put([...names(), name]); },
      remove: (name: string): void => put(names().filter(n => n !== name)),
      toggle: (name: string, force?: boolean): boolean => {
        const on = force ?? !names().includes(name);
        put(on ? [...names().filter(n => n !== name), name] : names().filter(n => n !== name));
        return on;
      },
    };
  }

  get children(): FakeElement[] {
    return this.kids.filter((k): k is FakeElement => k instanceof FakeElement);
  }

  append(...nodes: (FakeElement | FakeText | string)[]): void {
    for (const node of nodes) {
      const kid = typeof node === 'string' ? new FakeText(node) : node;
      if (kid instanceof FakeElement) {
        kid.remove();
        kid.moves++;
      }
      kid.parent = this;
      this.kids.push(kid);
    }
  }

  replaceChildren(...nodes: (FakeElement | FakeText | string)[]): void {
    for (const kid of this.kids) {
      kid.parent = null;
      if (kid instanceof FakeElement) kid.moves++;
    }
    this.kids = [];
    this.append(...nodes);
  }

  remove(): void {
    if (!this.parent) return;
    this.moves++;
    this.parent.kids = this.parent.kids.filter(k => k !== this);
    this.parent = null;
  }

  get textContent(): string {
    return this.kids.map(k => (k instanceof FakeText ? k.data : k.textContent)).join('');
  }
  set textContent(value: string) {
    this.replaceChildren(...(value ? [value] : []));
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, String(value));
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  get title(): string {
    return this.attrs.get('title') ?? '';
  }

  addEventListener(type: string, fn: Listener): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }
  fire(type: string): void {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn({ type, target: this, preventDefault() {}, stopPropagation() {} });
  }
  scrollIntoView(): void {}
  click(): void {
    this.fire('click');
  }
  /** Types into a field: sets the value and fires what a browser would. */
  enter(text: string): void {
    this.value = text;
    this.fire('input');
    this.fire('change');
  }

  /** Every element under this one that matches: `tag`, `.class`, `[attr]`, `[attr="value"]`, joined, and nested by spaces. */
  all(selector: string): FakeElement[] {
    const steps = selector.trim().split(/\s+/).map(step => {
      // Classes are read from what is left once the attributes are out: a value may have dots in it (an address).
      const bare = step.replace(/\[[^\]]*\]/g, '');
      return {
        tag: /^[a-z][\w-]*/i.exec(bare)?.[0]?.toUpperCase() ?? null,
        classes: [...bare.matchAll(/\.([\w-]+)/g)].map(m => m[1]!),
        attrs: [...step.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)].map(m => [m[1]!, m[2]] as const),
      };
    });
    const fits = (el: FakeElement, step: (typeof steps)[number]): boolean =>
      (!step.tag || el.tagName === step.tag) && step.classes.every(c => el.classList.contains(c))
      && step.attrs.every(([name, value]) => (value === undefined ? el.getAttribute(name) !== null : el.getAttribute(name) === value));
    const found: FakeElement[] = [];
    const walk = (el: FakeElement): void => {
      for (const kid of el.children) {
        let at: FakeElement | null = kid;
        let i = steps.length - 1;
        if (fits(kid, steps[i]!)) {
          i--;
          at = kid.parent;
          while (i >= 0 && at && at !== this.parent) {
            if (fits(at, steps[i]!)) i--;
            at = at.parent;
          }
          if (i < 0) found.push(kid);
        }
        walk(kid);
      }
    };
    walk(this);
    return found;
  }
  one(selector: string): FakeElement {
    const found = this.all(selector);
    if (found.length !== 1) throw new Error(`"${selector}" matched ${found.length} elements, not 1`);
    return found[0]!;
  }
  has(selector: string): boolean {
    return this.all(selector).length > 0;
  }
}
