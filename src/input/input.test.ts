import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

/** The few DOM globals Input touches, so its edge logic runs under plain Node. */
class FakeElement extends EventTarget {}
const pointer = { element: null as unknown };
const storage = new Map<string, string>();

beforeAll(() => {
  const win = new EventTarget();
  const doc = new EventTarget();
  Object.defineProperty(doc, 'pointerLockElement', { get: () => pointer.element });
  Object.assign(doc, { hidden: false, fullscreenElement: null, exitPointerLock: () => { pointer.element = null; } });
  Object.assign(globalThis, {
    window: win,
    document: doc,
    HTMLElement: FakeElement,
    WheelEvent: { DOM_DELTA_LINE: 1, DOM_DELTA_PAGE: 2 },
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
      removeItem: (k: string) => void storage.delete(k),
    },
  });
});

async function make() {
  const { createInput } = await import('./index');
  const canvas = new FakeElement() as unknown as HTMLCanvasElement;
  Object.assign(canvas, {
    requestPointerLock: () => {
      pointer.element = canvas;
      return Promise.resolve();
    },
  });
  return { input: createInput(canvas), canvas };
}

function key(type: 'keydown' | 'keyup', code: string, repeat = false): void {
  const e = new Event(type) as Event & { code: string; repeat: boolean };
  e.code = code;
  e.repeat = repeat;
  window.dispatchEvent(e);
}

function mouseMove(x: number, y: number): void {
  const e = new Event('mousemove') as Event & { movementX: number; movementY: number; isTrusted2: boolean };
  e.movementX = x;
  e.movementY = y;
  document.dispatchEvent(e);
}

beforeEach(() => {
  storage.clear();
  pointer.element = null;
});

describe('edges', () => {
  it('pressed lasts one frame and held stays until release', async () => {
    const { input } = await make();
    key('keydown', 'KeyW');
    expect(input.pressed('forward')).toBe(true);
    expect(input.isDown('forward')).toBe(true);
    input.endFrame();
    expect(input.pressed('forward')).toBe(false);
    expect(input.isDown('forward')).toBe(true);
    key('keyup', 'KeyW');
    expect(input.released('forward')).toBe(true);
    input.endFrame();
    expect(input.released('forward')).toBe(false);
    input.dispose();
  });

  it('keeps a tap that starts and ends between two frames', async () => {
    const { input } = await make();
    key('keydown', 'Space');
    key('keyup', 'Space');
    expect(input.pressed('jump')).toBe(true);
    expect(input.isDown('jump')).toBe(false);
    input.dispose();
  });

  it('ignores key repeat, and a second key on the same action makes no new edge', async () => {
    const { input } = await make();
    key('keydown', 'KeyC');
    input.endFrame();
    key('keydown', 'KeyC', true);
    expect(input.pressed('slide')).toBe(false);
    key('keydown', 'ControlLeft');
    expect(input.pressed('slide')).toBe(false);
    key('keyup', 'KeyC');
    expect(input.released('slide')).toBe(false);
    expect(input.isDown('slide')).toBe(true);
    key('keyup', 'ControlLeft');
    expect(input.released('slide')).toBe(true);
    input.dispose();
  });

  it('blur clears held keys but leaves bot input alone', async () => {
    const { input } = await make();
    key('keydown', 'KeyW');
    input.simulate('jump', true);
    window.dispatchEvent(new Event('blur'));
    expect(input.isDown('forward')).toBe(false);
    expect(input.released('forward')).toBe(true);
    expect(input.isDown('jump')).toBe(true);
    input.dispose();
  });
});

describe('look and wheel', () => {
  it('accumulates every mouse event between frames', async () => {
    const { input } = await make();
    input.requestLock();
    mouseMove(99, 99); // the first event after locking is the warp, and is dropped
    mouseMove(3, -1);
    mouseMove(4, -2);
    const look = input.consumeLook();
    expect(look).toEqual({ x: 7, y: -3 });
    expect(input.frameLook).toEqual({ x: 7, y: -3 });
    expect(input.consumeLook()).toEqual({ x: 0, y: 0 });
    input.dispose();
  });

  it('simulateLook works without pointer lock', async () => {
    const { input } = await make();
    input.simulateLook(10, 5);
    expect(input.consumeLook()).toEqual({ x: 10, y: 5 });
    input.dispose();
  });

  it('turns wheel pixels into notches and fires the weapon actions', async () => {
    const { input } = await make();
    const wheel = (deltaY: number) => {
      const e = new Event('wheel') as Event & { deltaY: number; deltaMode: number };
      e.deltaY = deltaY;
      e.deltaMode = 0;
      window.dispatchEvent(e);
    };
    wheel(40);
    expect(input.consumeWheel()).toBe(0);
    wheel(70);
    expect(input.pressed('weaponNext')).toBe(true);
    expect(input.isDown('weaponNext')).toBe(false);
    expect(input.consumeWheel()).toBe(1);
    input.dispose();
  });

  it('treats losing pointer lock as a pause press', async () => {
    const { input } = await make();
    input.requestLock();
    key('keydown', 'KeyW');
    input.endFrame();
    pointer.element = null;
    document.dispatchEvent(new Event('pointerlockchange'));
    expect(input.pressed('pause')).toBe(true);
    expect(input.isDown('forward')).toBe(false);
    input.dispose();
  });

  it('knows who let the lock go: the page may take it back without a gesture, the player\'s Esc may not', async () => {
    const { input } = await make();
    input.requestLock();
    expect(input.relockFree).toBe(false);
    // The page lets go (a shop opened with E): no pause press, and the lock can come straight back.
    input.releaseLock();
    document.dispatchEvent(new Event('pointerlockchange'));
    expect(input.pressed('pause')).toBe(false);
    expect(input.relockFree).toBe(true);
    input.requestLock();
    document.dispatchEvent(new Event('pointerlockchange'));
    expect(input.relockFree).toBe(false);
    // The player's Esc ends it: the browser wants a click or a key before it hands the mouse back.
    pointer.element = null;
    document.dispatchEvent(new Event('pointerlockchange'));
    expect(input.pressed('pause')).toBe(true);
    expect(input.relockFree).toBe(false);
    input.dispose();
  });
});

describe('rebinding', () => {
  it('defaults to Q for stims, leaves Y free, and keeps last weapon unbound but bindable', async () => {
    const { input } = await make();
    expect(input.bindingsFor('stim')).toEqual(['KeyQ']);
    expect(input.labelFor('stim')).toBe('Q');
    expect(input.bindingsFor('weaponLast')).toEqual([]);
    expect(input.labelFor('weaponLast')).toBe('');
    expect(input.conflicts('KeyQ')).toEqual(['stim']);
    expect(input.conflicts('KeyY')).toEqual([]);
    key('keydown', 'KeyQ');
    expect(input.pressed('stim')).toBe(true);
    expect(input.isDown('weaponLast')).toBe(false);
    expect(input.pressed('weaponLast')).toBe(false);
    expect(input.released('weaponLast')).toBe(false);
    key('keyup', 'KeyQ');
    input.endFrame();
    key('keydown', 'KeyY');
    expect(input.pressed('stim')).toBe(false);
    input.rebind('weaponLast', ['KeyK']);
    key('keydown', 'KeyK');
    expect(input.pressed('weaponLast')).toBe(true);
    input.rebind('weaponLast', []);
    expect(input.labelFor('weaponLast')).toBe('');
    expect(input.isDown('weaponLast')).toBe(false);
    input.dispose();
    const restored = await make();
    expect(restored.input.bindingsFor('weaponLast')).toEqual([]);
    restored.input.dispose();
  });

  it.each([false, true])('migrates untouched legacy pairs, full map: %s', async full => {
    const { DEFAULT_BINDINGS } = await import('./bindings');
    storage.set('op2.bindings.v1', JSON.stringify(full
      ? { ...DEFAULT_BINDINGS, stim: ['KeyY'], weaponLast: ['KeyQ'], jump: ['KeyK'] }
      : { jump: ['KeyK'] }));
    const { input } = await make();
    expect(input.bindingsFor('stim')).toEqual(['KeyQ']);
    expect(input.bindingsFor('weaponLast')).toEqual([]);
    expect(input.bindingsFor('jump')).toEqual(['KeyK']);
    input.rebind('reload', ['KeyU']);
    expect(JSON.parse(storage.get('op2.bindings.v2')!)).toMatchObject({ stim: ['KeyQ'], weaponLast: [] });
    input.resetBindings();
    expect(storage.has('op2.bindings.v1')).toBe(false);
    expect(storage.has('op2.bindings.v2')).toBe(false);
    input.dispose();
  });

  it.each([
    { stim: ['KeyU'], weaponLast: ['KeyQ'] },
    { stim: ['KeyY'], weaponLast: ['KeyK'] },
    { stim: [], weaponLast: ['KeyQ'] },
    { stim: ['KeyY', 'KeyU'], weaponLast: [] },
  ])('preserves customized legacy pairs: %j', async pair => {
    storage.set('op2.bindings.v1', JSON.stringify(pair));
    const { input } = await make();
    expect(input.bindingsFor('stim')).toEqual(pair.stim);
    expect(input.bindingsFor('weaponLast')).toEqual(pair.weaponLast);
    input.dispose();
  });

  it('preserves deliberately rebound legacy keys after a v2 save', async () => {
    storage.set('op2.bindings.v1', JSON.stringify({ stim: ['KeyU'], weaponLast: [] }));
    const first = await make();
    first.input.rebind('stim', ['KeyY']);
    first.input.rebind('weaponLast', ['KeyQ']);
    first.input.dispose();
    const second = await make();
    expect(second.input.bindingsFor('stim')).toEqual(['KeyY']);
    expect(second.input.bindingsFor('weaponLast')).toEqual(['KeyQ']);
    second.input.dispose();
  });

  it.each(['null', '[]', 'broken'])('uses new defaults for corrupt legacy storage: %s', async raw => {
    storage.set('op2.bindings.v1', raw);
    const { input } = await make();
    expect(input.bindingsFor('stim')).toEqual(['KeyQ']);
    expect(input.bindingsFor('weaponLast')).toEqual([]);
    input.dispose();
  });

  it('the co-op ping never lands on a key a saved map already uses', async () => {
    // Saved before the ping existed, with quick melee on the middle button and reload on P.
    storage.set('op2.bindings.v2', JSON.stringify({ melee: ['Mouse1'], reload: ['KeyP'] }));
    const both = await make();
    expect(both.input.bindingsFor('ping')).toEqual([]);
    expect(both.input.conflicts('Mouse1')).toEqual(['melee']);
    expect(both.input.conflicts('KeyP')).toEqual(['reload']);
    both.input.dispose();

    // One of its keys taken: it keeps the other.
    storage.set('op2.bindings.v2', JSON.stringify({ melee: ['Mouse1'] }));
    const one = await make();
    expect(one.input.bindingsFor('ping')).toEqual(['KeyP']);
    one.input.dispose();

    // A saved map that touches neither, and no saved map at all: both defaults.
    storage.set('op2.bindings.v2', JSON.stringify({ jump: ['KeyJ'] }));
    const free = await make();
    expect(free.input.bindingsFor('ping')).toEqual(['Mouse1', 'KeyP']);
    free.input.dispose();
    storage.clear();
    const fresh = await make();
    expect(fresh.input.bindingsFor('ping')).toEqual(['Mouse1', 'KeyP']);
    fresh.input.dispose();

    // Once the player has saved a ping key of their own, it is theirs, clash or not.
    storage.set('op2.bindings.v2', JSON.stringify({ melee: ['Mouse1'], ping: ['Mouse1'] }));
    const chosen = await make();
    expect(chosen.input.bindingsFor('ping')).toEqual(['Mouse1']);
    chosen.input.dispose();
  });

  it('rebinds, persists, and restores defaults', async () => {
    const first = await make();
    first.input.rebind('jump', ['KeyJ']);
    key('keydown', 'KeyJ');
    expect(first.input.pressed('jump')).toBe(true);
    key('keyup', 'KeyJ');
    first.input.dispose();

    const second = await make();
    expect(second.input.bindingsFor('jump')).toEqual(['KeyJ']);
    expect(second.input.labelFor('jump')).toBe('J');
    expect(second.input.conflicts('KeyW')).toEqual(['forward']);
    second.input.resetBindings();
    expect(second.input.bindingsFor('jump')).toEqual(['Space']);
    second.input.dispose();
  });

  it('captures the next key for a press-a-key prompt, and Esc cancels', async () => {
    const { input } = await make();
    const got: (string | null)[] = [];
    input.captureNext(c => got.push(c));
    key('keydown', 'KeyK');
    input.captureNext(c => got.push(c));
    key('keydown', 'Escape');
    expect(got).toEqual(['KeyK', null]);
    expect(input.pressed('pause')).toBe(false);
    input.dispose();
  });

  it('binds showMarkers to ShiftRight with conflict-safe migration and leaves vehicleVision optional/rebindable', async () => {
    const fresh = await make();
    expect(fresh.input.bindingsFor('dash')).toEqual(['ShiftLeft']);
    expect(fresh.input.bindingsFor('showMarkers')).toEqual(['ShiftRight']);
    expect(fresh.input.labelFor('showMarkers')).toBe('R Shift');
    expect(fresh.input.bindingsFor('vehicleVision')).toEqual([]);
    fresh.input.rebind('vehicleVision', ['Backquote']);
    expect(fresh.input.labelFor('vehicleVision')).toBe('~');
    fresh.input.dispose();

    // Existing saved defaults where dash still held both Shift keys migrate cleanly so showMarkers gets ShiftRight.
    storage.set('op2.bindings.v2', JSON.stringify({ dash: ['ShiftLeft', 'ShiftRight'] }));
    const migrated = await make();
    expect(migrated.input.bindingsFor('dash')).toEqual(['ShiftLeft']);
    expect(migrated.input.bindingsFor('showMarkers')).toEqual(['ShiftRight']);
    migrated.input.dispose();

    // Custom ShiftRight bindings on another action are respected (showMarkers does not double-bind).
    storage.set('op2.bindings.v2', JSON.stringify({ slide: ['ShiftRight'] }));
    const taken = await make();
    expect(taken.input.bindingsFor('showMarkers')).toEqual([]);
    taken.input.dispose();
  });
});

describe('firefox pointer lock and escape ordering', () => {
  it('caches unadjustedMovement unsupported after NotSupportedError and falls back to plain requestPointerLock', async () => {
    const { createInput } = await import('./index');
    const calls: unknown[][] = [];
    const canvas = new FakeElement() as unknown as HTMLCanvasElement;
    Object.assign(canvas, {
      requestPointerLock: (...args: unknown[]) => {
        calls.push(args);
        if (args.length > 0) {
          const err = Object.assign(new Error('The browser failed to lock the pointer.'), { name: 'NotSupportedError' });
          return Promise.reject(err);
        }
        pointer.element = canvas;
        return Promise.resolve();
      },
    });
    const input = createInput(canvas);

    input.requestLock();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual([[{ unadjustedMovement: true }], []]);
    expect(input.locked).toBe(true);
    expect(input.lockFailures).toBe(0);

    // Subsequent lock requests skip the unsupported options bag and run synchronously.
    input.releaseLock();
    document.dispatchEvent(new Event('pointerlockchange'));
    calls.length = 0;
    input.requestLock();
    expect(calls).toEqual([[]]);
    expect(input.locked).toBe(true);
    input.dispose();
  });

  it('recovers from synchronous throw and non-Promise pointerlockerror on unadjustedMovement', async () => {
    const { createInput } = await import('./index');
    // 1. Synchronous throw on options bag
    const syncCalls: unknown[][] = [];
    const syncCanvas = new FakeElement() as unknown as HTMLCanvasElement;
    Object.assign(syncCanvas, {
      requestPointerLock: (...args: unknown[]) => {
        syncCalls.push(args);
        if (args.length > 0) throw new TypeError('unsupported options');
        pointer.element = syncCanvas;
        return undefined;
      },
    });
    const syncInput = createInput(syncCanvas);
    syncInput.requestLock();
    expect(syncCalls).toEqual([[{ unadjustedMovement: true }], []]);
    expect(syncInput.locked).toBe(true);
    syncInput.dispose();

    // 2. Non-Promise browser (Firefox < 152 / older Safari) firing pointerlockerror
    pointer.element = null;
    const legacyCalls: unknown[][] = [];
    const legacyCanvas = new FakeElement() as unknown as HTMLCanvasElement;
    Object.assign(legacyCanvas, {
      requestPointerLock: (...args: unknown[]) => {
        legacyCalls.push(args);
        if (args.length === 0) pointer.element = legacyCanvas;
        return undefined;
      },
    });
    const legacyInput = createInput(legacyCanvas);
    legacyInput.requestLock();
    expect(legacyCalls).toEqual([[{ unadjustedMovement: true }]]);
    document.dispatchEvent(new Event('pointerlockerror'));
    expect(legacyCalls).toEqual([[{ unadjustedMovement: true }], []]);
    expect(legacyInput.locked).toBe(true);
    legacyInput.dispose();
  });

  it('reports SecurityError/NotAllowedError via lockFailures without retrying plain lock', async () => {
    const { createInput } = await import('./index');
    const calls: unknown[][] = [];
    const canvas = new FakeElement() as unknown as HTMLCanvasElement;
    Object.assign(canvas, {
      requestPointerLock: (...args: unknown[]) => {
        calls.push(args);
        const err = Object.assign(new Error('User gesture required'), { name: 'SecurityError' });
        return Promise.reject(err);
      },
    });
    const input = createInput(canvas);
    input.requestLock();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual([[{ unadjustedMovement: true }]]);
    expect(input.lockFailures).toBe(1);
    input.dispose();
  });

  it('keeps skipNextMove armed across (0, 0) events and filters post-lock warp spikes', async () => {
    const { input } = await make();
    input.requestLock();
    document.dispatchEvent(new Event('pointerlockchange'));
    // Zero-delta event must not consume the warp guard
    mouseMove(0, 0);
    // Actual warp spike is dropped by skipNextMove
    mouseMove(0, 43);
    // Double-warp spike within 80ms of lock (> 500px) is also dropped
    mouseMove(650, -20);
    // Real mouse look passes through cleanly
    mouseMove(12, -5);
    mouseMove(8, 3);
    expect(input.consumeLook()).toEqual({ x: 20, y: -2 });
    input.dispose();
  });

  it('prevents default on mousedown and auxclick while pointer-locked', async () => {
    const { input } = await make();
    input.requestLock();
    document.dispatchEvent(new Event('pointerlockchange'));

    const down = new Event('mousedown', { cancelable: true }) as Event & { button: number };
    down.button = 1; // middle-click ping
    window.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(input.pressed('ping')).toBe(true);

    const aux = new Event('auxclick', { cancelable: true }) as Event & { button: number };
    aux.button = 3; // side button back
    window.dispatchEvent(aux);
    expect(aux.defaultPrevented).toBe(true);
    input.dispose();
  });

  it('does not treat non-text inputs (like color pickers) as text fields', async () => {
    const { input } = await make();
    const colorInput = new FakeElement() as unknown as HTMLInputElement;
    Object.assign(colorInput, { tagName: 'INPUT', type: 'color', isContentEditable: false });
    const textInput = new FakeElement() as unknown as HTMLInputElement;
    Object.assign(textInput, { tagName: 'INPUT', type: 'text', isContentEditable: false });

    const onText = new Event('keydown') as Event & { code: string; repeat: boolean };
    onText.code = 'Escape';
    onText.repeat = false;
    Object.defineProperty(onText, 'target', { value: textInput });
    window.dispatchEvent(onText);
    expect(input.pressed('pause')).toBe(false);

    const onColor = new Event('keydown') as Event & { code: string; repeat: boolean };
    onColor.code = 'Escape';
    onColor.repeat = false;
    Object.defineProperty(onColor, 'target', { value: colorInput });
    window.dispatchEvent(onColor);
    expect(input.pressed('pause')).toBe(true);
    input.dispose();
  });

  it('Firefox Ordering A: keydown(Escape) before pointerlockchange keeps relockFree false', async () => {
    const { input } = await make();
    input.requestLock();
    document.dispatchEvent(new Event('pointerlockchange'));
    expect(input.locked).toBe(true);

    // Firefox fires keydown('Escape') while still pointer-locked -> Hud.pause() calls releaseLock()
    key('keydown', 'Escape');
    expect(input.pressed('pause')).toBe(true);
    input.releaseLock();
    input.endFrame();

    // pointerlockchange arrives ~27ms later
    document.dispatchEvent(new Event('pointerlockchange'));
    expect(input.locked).toBe(false);
    expect(input.relockFree).toBe(false);
    expect(input.pressed('pause')).toBe(false);
    input.dispose();
  });

  it('Firefox Ordering B: swallows a trailing keydown(Escape) right after pointerlockchange, but lets the next Escape through', async () => {
    const { input } = await make();
    let menuSawEsc = 0;
    const menuListener = (e: Event) => {
      if ((e as KeyboardEvent).code === 'Escape') menuSawEsc++;
    };
    window.addEventListener('keydown', menuListener);

    input.requestLock();
    document.dispatchEvent(new Event('pointerlockchange'));
    // pointerlockchange fires first (before keydown)
    pointer.element = null;
    document.dispatchEvent(new Event('pointerlockchange'));
    expect(input.pressed('pause')).toBe(true);
    input.endFrame();

    // Trailing keydown('Escape') from the same physical keypress must be swallowed before reaching menu listeners
    const trailing = new Event('keydown', { cancelable: true }) as Event & { code: string; repeat: boolean };
    trailing.code = 'Escape';
    trailing.repeat = false;
    window.dispatchEvent(trailing);
    expect(trailing.defaultPrevented).toBe(true);
    expect(menuSawEsc).toBe(0);

    // The player's next intentional Escape reaches the menu cleanly
    key('keyup', 'Escape');
    key('keydown', 'Escape');
    expect(menuSawEsc).toBe(1);

    window.removeEventListener('keydown', menuListener);
    input.dispose();
  });
});


