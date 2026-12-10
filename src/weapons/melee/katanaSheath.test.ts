import { describe, expect, it } from 'vitest';
import {
  AUTO_SHEATH_SECONDS,
  DASH_SLASH_DURATION,
  DASH_SLASH_WINDOW,
  DRAW_SLASH_DURATION,
  DRAW_SLASH_IMPACT,
  FLICK_CAST_AT,
  FLICK_DURATION,
  KatanaSheath,
  SHEATH_DURATION,
  type SheathEvent,
  type SheathStepInput,
} from './katanaSheath';

function step(sh: KatanaSheath, patch: Partial<SheathStepInput> = {}): SheathEvent[] {
  return sh.step({
    dt: 0.016,
    clickPressed: false,
    dashPressed: false,
    reloadPressed: false,
    busy: false,
    energy: false,
    committed: false,
    ...patch,
  });
}

function advance(sh: KatanaSheath, seconds: number, patch: Partial<SheathStepInput> = {}): SheathEvent[] {
  const all: SheathEvent[] = [];
  const stepDt = 0.01;
  let rem = seconds;
  while (rem > 1e-6) {
    const dt = Math.min(stepDt, rem);
    all.push(...step(sh, { ...patch, dt }));
    rem -= dt;
  }
  return all;
}

describe('KatanaSheath state machine', () => {
  it('starts sheathed on equip and performs an in-place draw slash on first click', () => {
    const sh = new KatanaSheath();
    sh.onEquip();
    expect(sh.state).toBe('sheathed');
    expect(sh.ownsViewmodel).toBe(true);
    expect(sh.isDrawn).toBe(false);

    const startEv = step(sh, { clickPressed: true });
    expect(sh.state).toBe('drawing');
    expect(startEv).toContain('startDrawSlash');

    // Impact fires at DRAW_SLASH_IMPACT.
    const midEv = advance(sh, DRAW_SLASH_IMPACT + 0.02);
    expect(midEv).toContain('drawSlashImpact');

    // Finishes into drawn state.
    advance(sh, DRAW_SLASH_DURATION);
    expect(sh.state).toBe('drawn');
    expect(sh.isDrawn).toBe(true);
    expect(sh.ownsViewmodel).toBe(false);
  });

  it('auto-sheathes a clean drawn blade after 30 s of inactivity and resets timer on activity', () => {
    const sh = new KatanaSheath();
    sh.state = 'drawn';

    // Busy (swinging / guarding) prevents timer from accumulating.
    advance(sh, 20, { busy: true });
    expect(sh.state).toBe('drawn');
    expect(sh.idleCleanTime).toBe(0);

    // 29 s idle still drawn.
    advance(sh, AUTO_SHEATH_SECONDS - 1);
    expect(sh.state).toBe('drawn');

    // Crossing 30 s triggers sheathing with slide + click cues into sheathed.
    const ev = advance(sh, 1.0 + SHEATH_DURATION + 0.05);
    expect(ev).toContain('startSheath');
    expect(ev).toContain('sheathSlide');
    expect(ev).toContain('sheathClick');
    expect(sh.state).toBe('sheathed');
  });

  it('never auto-sheathes a bloody blade', () => {
    const sh = new KatanaSheath();
    sh.state = 'drawn';
    sh.markBloody(false);
    expect(sh.bloody).toBe(true);

    const ev = advance(sh, 120);
    expect(sh.state).toBe('drawn');
    expect(sh.bloody).toBe(true);
    expect(ev).not.toContain('startSheath');
  });

  it('R on a bloody drawn blade runs blood flick, clears blood, then sheathes', () => {
    const sh = new KatanaSheath();
    sh.state = 'drawn';
    sh.markBloody(false);

    const ev1 = step(sh, { reloadPressed: true });
    expect(sh.state).toBe('flicking');
    expect(ev1).toContain('startFlick');
    expect(sh.bloody).toBe(true);

    // Past FLICK_CAST_AT clears blood.
    const ev2 = advance(sh, FLICK_CAST_AT + 0.02);
    expect(ev2).toContain('flickWhoosh');
    expect(ev2).toContain('flickClean');
    expect(sh.bloody).toBe(false);

    // Finishes flick into sheathing -> sheathed.
    const ev3 = advance(sh, FLICK_DURATION + SHEATH_DURATION + 0.05);
    expect(ev3).toContain('startSheath');
    expect(ev3).toContain('sheathSlide');
    expect(ev3).toContain('sheathClick');
    expect(sh.state).toBe('sheathed');
  });

  it('R on a clean drawn blade (or energy blade) sheathes directly without flicking', () => {
    const sh = new KatanaSheath();
    sh.state = 'drawn';
    sh.bloody = false;

    const ev = step(sh, { reloadPressed: true });
    expect(sh.state).toBe('sheathing');
    expect(ev).toContain('startSheath');
    expect(ev).not.toContain('startFlick');
    expect(sh.sheathFromFlick).toBe(false);

    advance(sh, SHEATH_DURATION + 0.05);
    expect(sh.state).toBe('sheathed');
  });

  it('allows attack clicks to interrupt sheathing (draw again) and flicking (attack immediately)', () => {
    const sh = new KatanaSheath();
    sh.state = 'drawn';
    step(sh, { reloadPressed: true });
    expect(sh.state).toBe('sheathing');

    // Click during sheathing starts a draw slash again.
    const evDraw = step(sh, { clickPressed: true });
    expect(sh.state).toBe('drawing');
    expect(evDraw).toContain('startDrawSlash');

    // Click during flicking cancels back to drawn for immediate attack.
    sh.state = 'drawn';
    sh.markBloody(false);
    step(sh, { reloadPressed: true });
    expect(sh.state).toBe('flicking');
    const evInt = step(sh, { clickPressed: true });
    expect(sh.state).toBe('drawn');
    expect(evInt).toContain('interruptToAttack');
  });

  it('triggers Dash Slash from sheath on Shift + click within 0.15 s in either order or simultaneously', () => {
    // 1. Shift first, then click within 0.15 s.
    const s1 = new KatanaSheath();
    s1.onEquip();
    step(s1, { dashPressed: true, dt: 0.01 });
    advance(s1, DASH_SLASH_WINDOW * 0.6);
    const e1 = step(s1, { clickPressed: true, dt: 0.01 });
    expect(s1.state).toBe('dashSlashing');
    expect(e1).toContain('startDashSlash');
    advance(s1, DASH_SLASH_DURATION + 0.05);
    expect(s1.state).toBe('drawn');

    // 2. Click first, then Shift within 0.15 s (before draw impact).
    const s2 = new KatanaSheath();
    s2.onEquip();
    step(s2, { clickPressed: true, dt: 0.01 });
    expect(s2.state).toBe('drawing');
    advance(s2, 0.05);
    const e2 = step(s2, { dashPressed: true, dt: 0.01 });
    expect(s2.state).toBe('dashSlashing');
    expect(e2).toContain('startDashSlash');

    // 3. Simultaneous Shift + click.
    const s3 = new KatanaSheath();
    s3.onEquip();
    const e3 = step(s3, { dashPressed: true, clickPressed: true, dt: 0.01 });
    expect(s3.state).toBe('dashSlashing');
    expect(e3).toContain('startDashSlash');
  });

  it('does NOT trigger Dash Slash outside the 0.15 s window or when already drawn', () => {
    // Outside 0.15 s window from sheath -> plain draw slash.
    const s1 = new KatanaSheath();
    s1.onEquip();
    step(s1, { dashPressed: true, dt: 0.01 });
    advance(s1, DASH_SLASH_WINDOW + 0.05);
    const e1 = step(s1, { clickPressed: true, dt: 0.01 });
    expect(s1.state).toBe('drawing');
    expect(e1).not.toContain('startDashSlash');

    // Already drawn: simultaneous Shift + click never triggers Dash Slash.
    const s2 = new KatanaSheath();
    s2.state = 'drawn';
    const e2 = step(s2, { dashPressed: true, clickPressed: true, dt: 0.01 });
    expect(s2.state).toBe('drawn');
    expect(e2).not.toContain('startDashSlash');
  });

  it('tracks dashIsBoost and holds dashSlashing for BOOST_SLASH_DURATION when Jump Jet boost is true', () => {
    const sh = new KatanaSheath();
    sh.onEquip();
    const ev = step(sh, { dashPressed: true, clickPressed: true, boost: true, dt: 0.01 });
    expect(sh.state).toBe('dashSlashing');
    expect(sh.dashIsBoost).toBe(true);
    expect(ev).toContain('startDashSlash');

    // Past regular DASH_SLASH_DURATION (0.34 s) it is still mid-Boost Slash.
    advance(sh, DASH_SLASH_DURATION + 0.02);
    expect(sh.state).toBe('dashSlashing');
    expect(sh.dashIsBoost).toBe(true);

    // Finishes cleanly once BOOST_SLASH_DURATION (0.42 s) elapses.
    advance(sh, 0.12);
    expect(sh.state).toBe('drawn');
    expect(sh.dashIsBoost).toBe(false);
  });
});
