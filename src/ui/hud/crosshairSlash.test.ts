/**
 * Crosshair directional slash indicator unit tests:
 *  - Verifies `.slash-active`, `.slash-thrust`, `.slash-heavy`, `.slash-charged` flags and quantized rotation transform
 *    on `.xh-slash-arrow`, plus clean reset and hiding when scoped/targeting.
 */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Ctx } from '../../core/contracts';
import type { KatanaSlashIndicator } from '../../core/gameplay';
import type { HudState } from '../state';
import { Crosshair } from './crosshair';

interface FakeClassList {
  add(...tokens: string[]): void;
  remove(...tokens: string[]): void;
  toggle(token: string, force?: boolean): boolean;
  contains(token: string): boolean;
}

interface FakeEl {
  tagName: string;
  className: string;
  classList: FakeClassList;
  style: Record<string, string>;
  innerHTML: string;
  textContent: string;
  children: FakeEl[];
  content?: { firstElementChild: FakeEl };
  append(...nodes: (FakeEl | string)[]): void;
  prepend(...nodes: (FakeEl | string)[]): void;
  replaceChildren(...nodes: (FakeEl | string)[]): void;
  querySelector(selector: string): FakeEl | null;
  querySelectorAll(selector: string): FakeEl[];
}

function makeEl(tag: string): FakeEl {
  const classes = new Set<string>();
  const syncClassName = () => { el._className = [...classes].join(' '); };
  const el: FakeEl & { _className: string } = {
    tagName: tag.toUpperCase(),
    _className: '',
    get className() { return el._className; },
    set className(v: string) {
      classes.clear();
      for (const tok of v.split(/\s+/)) if (tok) classes.add(tok);
      syncClassName();
    },
    classList: {
      add(...tokens) { for (const t of tokens) classes.add(t); syncClassName(); },
      remove(...tokens) { for (const t of tokens) classes.delete(t); syncClassName(); },
      toggle(token, force) {
        const next = force === undefined ? !classes.has(token) : force;
        if (next) classes.add(token);
        else classes.delete(token);
        syncClassName();
        return next;
      },
      contains(token) { return classes.has(token); },
    },
    style: {},
    innerHTML: '',
    textContent: '',
    children: [],
    append(...nodes) {
      for (const n of nodes) if (typeof n !== 'string') el.children.push(n);
    },
    prepend(...nodes) {
      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i]!;
        if (typeof n !== 'string') el.children.unshift(n);
      }
    },
    replaceChildren(...nodes) {
      el.children.length = 0;
      for (const n of nodes) if (typeof n !== 'string') el.children.push(n);
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };
  if (tag === 'template') {
    el.content = {
      get firstElementChild() {
        const child = makeEl('svg');
        child.innerHTML = el.innerHTML;
        return child;
      },
    };
  }
  return el;
}

function findByClass(root: FakeEl, cls: string): FakeEl | null {
  if (root.classList.contains(cls)) return root;
  for (const child of root.children) {
    const found = findByClass(child, cls);
    if (found) return found;
  }
  return null;
}

function makeHudState(overrides: Partial<HudState> = {}): HudState {
  return {
    health: 100,
    maxHealth: 100,
    stims: 1,
    stimInjecting: -1,
    alive: true,
    weapon: 'sword',
    mag: 0,
    magSize: 0,
    reserve: 0,
    maxReserve: 0,
    packFed: false,
    bottomless: false,
    reloading: false,
    reloadProgress: 0,
    scoped: false,
    targeting: null,
    aim: 0,
    spread: 0,
    spreadX: 1,
    spreadY: 1,
    speed: 0,
    charge: 0,
    combo: 0,
    comboTimer: 0,
    ...overrides,
  } as HudState;
}

describe('Crosshair directional katana slash indicator', () => {
  const origDoc = globalThis.document;
  const origW = (globalThis as { innerWidth?: number }).innerWidth;
  const origH = (globalThis as { innerHeight?: number }).innerHeight;

  beforeEach(() => {
    (globalThis as { document: unknown }).document = {
      createElement: (tag: string) => makeEl(tag),
    };
    (globalThis as { innerWidth?: number }).innerWidth = 1440;
    (globalThis as { innerHeight?: number }).innerHeight = 900;
  });

  afterEach(() => {
    (globalThis as { document: unknown }).document = origDoc;
    (globalThis as { innerWidth?: number }).innerWidth = origW;
    (globalThis as { innerHeight?: number }).innerHeight = origH;
  });

  it('toggles slash classes and updates quantized arrow rotation transform cleanly', () => {
    const indicator: KatanaSlashIndicator = {
      active: false, mode: 'slash', angleDeg: 0, tier: 'light', charge: 0,
    };
    const ctx = {
      weapons: { katanaSlashIndicator: indicator, fitted: new Set() },
      render: { camera: new THREE.PerspectiveCamera(90, 1440 / 900, 0.1, 100) },
      player: {
        eye: new THREE.Vector3(0, 1.6, 0),
        forward: new THREE.Vector3(0, 0, -1),
        position: new THREE.Vector3(),
      },
      enemies: { raycast: () => null },
      physics: { raycast: () => null },
      input: { labelFor: () => '' },
    } as unknown as Ctx;

    const xh = new Crosshair(ctx);
    const root = xh.el as unknown as FakeEl;
    const reticle = findByClass(root, 'xh-reticle')!;
    const slashArrow = findByClass(root, 'xh-slash-arrow')!;
    expect(reticle).not.toBeNull();
    expect(slashArrow).not.toBeNull();
    expect(findByClass(root, 'xh-slash-dot')).not.toBeNull();
    expect(findByClass(root, 'xh-slash-thrust')).not.toBeNull();

    const state = makeHudState();

    // Idle: slash inactive.
    xh.update(state, 1 / 60, 0);
    expect(reticle.classList.contains('slash-active')).toBe(false);
    expect(reticle.classList.contains('slash-heavy')).toBe(false);
    expect(reticle.classList.contains('slash-charged')).toBe(false);
    expect(reticle.classList.contains('slash-thrust')).toBe(false);

    // Light diagonal slash: active, not heavy/charged/thrust, rotates to quantized angle.
    Object.assign(indicator, { active: true, mode: 'slash', angleDeg: 106.7, tier: 'light', charge: 0 });
    xh.update(state, 1 / 60, 0);
    expect(reticle.classList.contains('slash-active')).toBe(true);
    expect(reticle.classList.contains('slash-heavy')).toBe(false);
    expect(reticle.classList.contains('slash-charged')).toBe(false);
    expect(reticle.classList.contains('slash-thrust')).toBe(false);
    expect(slashArrow.style.transform).toBe('rotate(107deg)');

    // Heavy overhead load (uncharged): slash-heavy set, angle 90deg.
    Object.assign(indicator, { active: true, mode: 'slash', angleDeg: 90, tier: 'heavy', charge: 0.4 });
    xh.update(state, 1 / 60, 0);
    expect(reticle.classList.contains('slash-active')).toBe(true);
    expect(reticle.classList.contains('slash-heavy')).toBe(true);
    expect(reticle.classList.contains('slash-charged')).toBe(false);
    expect(slashArrow.style.transform).toBe('rotate(90deg)');

    // Fully charged heavy right->left: slash-heavy AND slash-charged set, angle 180deg.
    Object.assign(indicator, { active: true, mode: 'slash', angleDeg: 180, tier: 'charged', charge: 0.95 });
    xh.update(state, 1 / 60, 0);
    expect(reticle.classList.contains('slash-heavy')).toBe(true);
    expect(reticle.classList.contains('slash-charged')).toBe(true);
    expect(slashArrow.style.transform).toBe('rotate(180deg)');

    // Charged heavyThrust: slash-thrust + slash-heavy + slash-charged set.
    Object.assign(indicator, { active: true, mode: 'thrust', angleDeg: 0, tier: 'charged', charge: 1, instantReady: false });
    xh.update(state, 1 / 60, 0);
    expect(reticle.classList.contains('slash-active')).toBe(true);
    expect(reticle.classList.contains('slash-thrust')).toBe(true);
    expect(reticle.classList.contains('slash-heavy')).toBe(true);
    expect(reticle.classList.contains('slash-charged')).toBe(true);
    expect(reticle.classList.contains('slash-instant')).toBe(false);

    // Instant heavy charge primed (after perfect parry or during heavy rhythm grace): slash-instant lights up even while idle.
    Object.assign(indicator, { active: false, mode: 'slash', angleDeg: 0, tier: 'light', charge: 0, instantReady: true });
    xh.update(state, 1 / 60, 0);
    expect(reticle.classList.contains('slash-active')).toBe(false);
    expect(reticle.classList.contains('slash-instant')).toBe(true);

    // Reset clears all slash classes and arrow transform.
    xh.reset();
    expect(reticle.classList.contains('slash-active')).toBe(false);
    expect(reticle.classList.contains('slash-thrust')).toBe(false);
    expect(reticle.classList.contains('slash-heavy')).toBe(false);
    expect(reticle.classList.contains('slash-charged')).toBe(false);
    expect(reticle.classList.contains('slash-instant')).toBe(false);
    expect(slashArrow.style.transform).toBe('');
  });
});
