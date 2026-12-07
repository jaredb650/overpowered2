import { describe, expect, it } from 'vitest';
import { isKatanaExecution, isKatanaSource, severSound } from './severSound';

describe('the sound of a limb coming off, the same on every screen', () => {
  it('the katana chops a limb and beheads at the neck, with any of its moves', () => {
    for (const source of ['sword', 'sword_wave', 'sword_flurry', 'sword_tornado']) {
      expect(severSound('armL', { type: 'slash', source })).toBe('katana_sever');
      expect(severSound('head', { type: 'slash', source })).toBe('katana_behead');
    }
  });
  it('the energy blade cauterizes: nothing here, its sear is heard from Melee', () => {
    expect(severSound('armL', { type: 'slash', source: 'sword', vaporize: true })).toBeNull();
    expect(severSound('head', { type: 'slash', source: 'sword_wave', vaporize: true })).toBeNull();
  });
  it('anything else rips, the katana\'s parried shot and a blunt katana blow included', () => {
    expect(severSound('armL', { type: 'bullet', source: 'smg' })).toBe('limb_rip');
    expect(severSound('head', { type: 'slash', source: 'sword_deflect' })).toBe('limb_rip');
    expect(severSound('legR', { type: 'melee', source: 'sword' })).toBe('limb_rip');
    expect(severSound('armR', { type: 'slash', source: 'machete' })).toBe('limb_rip');
    // A burning round that cauterizes is still a rip: only the katana's cut is silent.
    expect(severSound('armR', { type: 'bullet', source: 'lance', vaporize: true })).toBe('limb_rip');
  });
  it('knows the katana by its source', () => {
    expect(isKatanaSource('sword')).toBe(true);
    expect(isKatanaSource('sword_wave')).toBe(true);
    expect(isKatanaSource('sword_deflect')).toBe(false);
    expect(isKatanaSource('swordfish')).toBe(false);
  });

  it('knows a katana execution, whose scene plays its own cut', () => {
    expect(isKatanaExecution('execute_katanaRise')).toBe(true);
    expect(isKatanaExecution('execute_katanaBehead')).toBe(true);
    expect(isKatanaExecution('execute_knife')).toBe(false);
    expect(isKatanaExecution('sword')).toBe(false);
  });
});
