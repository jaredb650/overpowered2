import { describe, expect, it } from 'vitest';
import { TIP_TARGETS, placeTip, tipText } from './tip';
import { FIXED_TIPS, fixedTip } from './tips';

describe('hover box text', () => {
  it('shows a button\'s full label when it has no description', () => {
    expect(tipText({ textContent: '  Quiver: draw it,\n five targets ahead to paint ' })).toEqual({
      title: 'Quiver: draw it, five targets ahead to paint', body: '',
    });
  });
  it('shows the description under the label', () => {
    expect(tipText({ textContent: 'God mode', dataset: { tip: 'You cannot be hurt.' } })).toEqual({ title: 'God mode', body: 'You cannot be hurt.' });
  });
  it('prefers data-label over the node text (a slider\'s text includes its value)', () => {
    expect(tipText({ textContent: 'World speed1.00x', dataset: { label: 'World speed' } })?.title).toBe('World speed');
  });
  it('says nothing for an empty control', () => {
    expect(tipText({ textContent: '  ' })).toBeNull();
  });
  it('targets buttons, checkboxes and sliders', () => {
    expect(TIP_TARGETS).toContain('button');
    expect(TIP_TARGETS).toContain('.lab-check');
    expect(TIP_TARGETS).toContain('.lab-slider');
  });
});

describe('hover box position', () => {
  it('sits right and below the cursor when there is room', () => {
    expect(placeTip(100, 100, 200, 60, 1440, 900)).toEqual({ left: 114, top: 114 });
  });
  it('flips left of the cursor at the right edge, where the panel sits', () => {
    const at = placeTip(1400, 100, 200, 60, 1440, 900);
    expect(at.left).toBe(1400 - 14 - 200);
  });
  it('flips above the cursor at the bottom edge and always stays on screen', () => {
    const at = placeTip(1430, 895, 280, 90, 1440, 900);
    expect(at.top + 90).toBeLessThanOrEqual(900);
    expect(at.left + 280).toBeLessThanOrEqual(1440);
    expect(at.left).toBeGreaterThanOrEqual(0);
    expect(at.top).toBeGreaterThanOrEqual(0);
  });
});

describe('written descriptions', () => {
  it('has a plain sentence for every fixed control', () => {
    for (const [label, text] of Object.entries(FIXED_TIPS)) {
      expect(text.length, label).toBeGreaterThan(15);
      expect(text, label).toMatch(/[.)]$/);
    }
  });
  it('describes the speed and row buttons by pattern', () => {
    expect(fixedTip('0.5x')).toMatch(/speed/);
    expect(fixedTip('Spawn row of 6')).toMatch(/row/);
    expect(fixedTip('JUGGERNAUT')).toBe('');
  });
});
