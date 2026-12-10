/**
 * InstinctHud unit tests:
 *  - No screen-dimming radial overlay (`instinct-dim`) is created or mounted.
 *  - Pooled 2D skull markers and `[LMB] EXECUTE` prompt still activate, project, and reset cleanly.
 */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Ctx } from '../../core/contracts';
import type { InstinctHudMarker } from '../../core/gameplay';
import { InstinctHud } from './instinctHud';

interface FakeEl {
  tagName: string;
  className: string;
  style: Record<string, string>;
  innerHTML: string;
  textContent: string;
  children: FakeEl[];
  append(...nodes: (FakeEl | string)[]): void;
}

function makeEl(tag: string): FakeEl {
  const el: FakeEl = {
    tagName: tag.toUpperCase(),
    className: '',
    style: {},
    innerHTML: '',
    textContent: '',
    children: [],
    append(...nodes) {
      for (const n of nodes) if (typeof n !== 'string') el.children.push(n);
    },
  };
  return el;
}

describe('InstinctHud', () => {
  const origDoc = globalThis.document;
  const origW = (globalThis as { innerWidth?: number }).innerWidth;
  const origH = (globalThis as { innerHeight?: number }).innerHeight;

  beforeEach(() => {
    (globalThis as { document: unknown }).document = {
      createElement: (tag: string) => makeEl(tag),
    };
    (globalThis as { innerWidth?: number }).innerWidth = 1280;
    (globalThis as { innerHeight?: number }).innerHeight = 720;
  });

  afterEach(() => {
    (globalThis as { document: unknown }).document = origDoc;
    (globalThis as { innerWidth?: number }).innerWidth = origW;
    (globalThis as { innerHeight?: number }).innerHeight = origH;
  });

  it('omits any screen-dimming overlay while keeping skull markers and execute prompt functional', () => {
    const camera = new THREE.PerspectiveCamera(75, 1280 / 720, 0.1, 100);
    camera.position.set(0, 1.6, 0);
    camera.lookAt(0, 1.6, -5);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();

    const ctx = { render: { camera } } as unknown as Ctx;
    const hud = new InstinctHud(ctx);
    const root = hud.el as unknown as FakeEl;

    // Only skulls layer and execute prompt exist — no instinct-dim overlay.
    expect(root.children.map(c => c.className)).toEqual(['instinct-skulls', 'instinct-prompt']);
    expect(root.children.some(c => c.className.includes('dim'))).toBe(false);

    const skullsLayer = root.children[0]!;
    const promptEl = root.children[1]!;
    expect(promptEl.style.display).toBe('none');
    expect(skullsLayer.children.length).toBeGreaterThan(0);

    const markers: InstinctHudMarker[] = [
      { position: new THREE.Vector3(0, 2.0, -5), targeted: true },
      { position: new THREE.Vector3(1.5, 2.0, -6), targeted: false },
    ];
    hud.setState({ active: true, markers, count: 2, hasTarget: true });
    hud.update(1 / 60);

    // Prompt becomes visible and both projected skull markers show with distinct targeted/default styling.
    expect(promptEl.style.display).toBe('');
    expect(skullsLayer.children[0]!.style.display).toBe('');
    expect(skullsLayer.children[0]!.style.color).toBe('#ff4a2e');
    expect(skullsLayer.children[1]!.style.display).toBe('');
    expect(skullsLayer.children[1]!.style.color).toBe('#ffb07c');
    expect(skullsLayer.children[2]!.style.display).toBe('none');

    // Reset hides prompt and all skulls cleanly.
    hud.reset();
    expect(promptEl.style.display).toBe('none');
    expect(skullsLayer.children[0]!.style.display).toBe('none');
    expect(skullsLayer.children[1]!.style.display).toBe('none');
  });
});
