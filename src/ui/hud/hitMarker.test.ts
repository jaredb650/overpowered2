/**
 * The kill hit marker is red (owner, 2026-12-06: a kick kill must show a red marker, clearly not a hit's). Every kill uses it,
 * so a kick kill does too; the kick's own tests check that each kick kill asks for `kill` (weapons/melee/kick.test.ts,
 * kickFlight.test.ts). This holds the colours: the kill marker's fill is the blood red, the body hit's white.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = (name: string) => readFileSync(join(__dirname, '../css', name), 'utf8');

describe('the hit markers\' colours', () => {
  it('the kill marker is the blood red, and the body hit is white', () => {
    const hud = css('hud.css');
    expect(hud).toMatch(/\.hm-kill \.xh-svg \* \{ fill: var\(--blood\); \}/);
    expect(hud).toMatch(/\.hm-body \.xh-svg \* \{ fill: #fff; \}/);
    const blood = /--blood:\s*#([0-9a-f]{6})/i.exec(css('base.css'))?.[1];
    expect(blood).toBeDefined();
    const [r, g, b] = [0, 2, 4].map(i => parseInt(blood!.slice(i, i + 2), 16));
    // Red: a strong red channel, the others well under it.
    expect(r).toBeGreaterThan(200);
    expect(g!).toBeLessThan(r! * 0.35);
    expect(b!).toBeLessThan(r! * 0.35);
  });
});
