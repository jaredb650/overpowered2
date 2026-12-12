import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { WEAPON_ORDER } from '../../src/weapons/data';
import { weaponIcon, weaponProfile } from '../../src/ui/icons';
import { LEGACY_BUZZSAW } from '../../src/ui/weaponProfiles';

it('keeps the checked-in silhouettes in sync with the 3D models', () => {
  // Isolate the bake's stand-in document and materials from the game tests.
  execFileSync(process.execPath, ['--import', 'tsx', 'tools/bake/weaponIcons.ts', '--check']);
});

it('fits every profile inside the HUD stroke margin and uses the same path in menus and PvP', () => {
  const profiles = WEAPON_ORDER.map(id => {
    const profile = weaponProfile(id);
    expect(weaponIcon(id)).toContain(`<path d="${profile.d}"`);
    return profile;
  });
  for (const { d, width, height } of [...profiles, LEGACY_BUZZSAW]) {
    const coords = d.match(/-?[\d.]+/g)!.map(Number);
    const xs = coords.filter((_, i) => i % 2 === 0);
    const ys = coords.filter((_, i) => i % 2 === 1);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...xs)).toBeLessThanOrEqual(95);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...ys)).toBeLessThanOrEqual(31);
    expect(Math.abs(Math.max(...xs) - Math.min(...xs) - width)).toBeLessThan(1);
    expect(Math.abs(Math.max(...ys) - Math.min(...ys) - height)).toBeLessThan(1);
  }
});
