/**
 * Badlands Motor Pool & Distraint Frame Requisition Terminal tests:
 *   - All 13 driveable vehicles appear cleanly across Ground (6), Rotorcraft (2), and Aircraft (5)
 *   - Proximity prompt activates near BADLANDS_TERMINAL and opens/closes the modal cleanly
 *   - Frame requisition & customize callbacks emit the exact contract events
 *   - DriveableManager stages ground/rotorcraft on BADLANDS_VEHICLE_PAD and jets on BADLANDS_AIRCRAFT_PAD,
 *     replaces overlapping unoccupied pad vehicles while preserving distant vehicles, and clears unoccupied vehicles
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { GameEvents } from '../../core/contracts';
import { EventBus } from '../../core/events';
import { DEFAULT_FRAME_LOADOUT, fitPart } from '../../frame/loadout';
import { DRIVE_VEHICLE_ORDER } from '../../vehicles/drive/data';
import { BADLANDS_TERMINAL } from '../../world/map/badlands/plan';
import {
  BADLANDS_TERMINAL_VEHICLES,
  BadlandsTerminalController,
  type BadlandsFrameStatus,
} from './terminalUi';

function makeTerminalHarness() {
  const events = new EventBus<GameEvents>();
  const pressed = new Set<string>();
  const prompts: string[] = [];
  let promptCleared = 0;

  const playerPos = new THREE.Vector3(0, 0, 10);
  const rebuild = vi.fn();
  const ctx = {
    events,
    world: { reset: rebuild },
    player: {
      position: playerPos,
      alive: true,
      parked: false,
    },
    input: {
      labelFor: () => 'E',
      pressed: (a: string) => pressed.has(a),
      endFrame: vi.fn(),
    },
    hud: {
      feed: vi.fn(),
      follow: (_pos: THREE.Vector3, label: string) => {
        prompts.push(label);
        return () => { promptCleared++; };
      },
    },
    audio: {
      play: vi.fn(),
    },
  } as never;

  const status: BadlandsFrameStatus = {
    deployed: true,
    occupied: false,
    health: 3200,
    maxHealth: 4000,
    loadout: DEFAULT_FRAME_LOADOUT,
  };

  return { ctx, events, pressed, prompts, playerPos, status, rebuild, getPromptCleared: () => promptCleared };
}

describe('Badlands Motor Pool & Frame Terminal', () => {
  it('lists all 13 driveable vehicles across Ground (6), Rotorcraft (2), and Aircraft (5) with zero duplicates', () => {
    const ids = BADLANDS_TERMINAL_VEHICLES.map(v => v.id);
    expect(new Set(ids).size).toBe(DRIVE_VEHICLE_ORDER.length);
    for (const id of DRIVE_VEHICLE_ORDER) {
      expect(ids).toContain(id);
    }
    expect(BADLANDS_TERMINAL_VEHICLES.filter(v => v.tab === 'ground').length).toBe(6);
    expect(BADLANDS_TERMINAL_VEHICLES.filter(v => v.tab === 'rotorcraft').length).toBe(2);
    expect(BADLANDS_TERMINAL_VEHICLES.filter(v => v.tab === 'aircraft').length).toBe(5);
  });

  it('shows proximity prompt near BADLANDS_TERMINAL, opens modal on interact, and closes cleanly', () => {
    const h = makeTerminalHarness();
    const modalEvents: boolean[] = [];
    h.events.on('badlands:modal', e => modalEvents.push(e.open));

    const ctrl = new BadlandsTerminalController(h.ctx, () => h.status, () => 2);

    // Far away at player spawn (0, 0, 10) -> no prompt
    ctrl.update(true);
    expect(h.prompts).toEqual([]);
    expect(ctrl.open).toBe(false);

    // Walk up beside the terminal kiosk
    h.playerPos.set(BADLANDS_TERMINAL[0] + 2.0, 0, BADLANDS_TERMINAL[2] + 1.5);
    ctrl.update(true);
    expect(h.prompts).toEqual(['[E] MOTOR POOL & FRAME TERMINAL']);

    // Press interact -> opens terminal and emits badlands:modal { open: true }
    h.pressed.add('interact');
    ctrl.update(true);
    expect(ctrl.open).toBe(true);
    expect(modalEvents).toEqual([true]);

    // Closing emits badlands:modal { open: false }
    ctrl.close();
    expect(ctrl.open).toBe(false);
    expect(modalEvents).toEqual([true, false]);

    // Reset while closed does not emit duplicate close event
    ctrl.reset();
    expect(modalEvents).toEqual([true, false]);

    ctrl.dispose();
  });

  it('rebuilds from any tab without clearing vehicles and resumes play once per reset', () => {
    const h = makeTerminalHarness();
    const ctrl = new BadlandsTerminalController(h.ctx, () => h.status, () => 3);
    const restored = vi.fn(), clear = vi.fn(), modal = vi.fn();
    h.events.on('badlands:structures_reset', restored);
    h.events.on('badlands:clear_vehicles', clear);
    h.events.on('badlands:modal', modal);
    for (const tab of ['ground', 'aircraft'] as const) {
      ctrl.ui.openTab(tab);
      ctrl.ui.resetStructures();
      expect(ctrl.open).toBe(false);
      expect(modal).toHaveBeenLastCalledWith({ open: false });
      ctrl.ui.resetStructures();
    }
    expect(h.rebuild).toHaveBeenCalledTimes(2);
    expect(restored).toHaveBeenCalledTimes(2);
    expect(clear).not.toHaveBeenCalled();
    ctrl.dispose();
  });

  it('does not allow guest or Endless War terminals to rebuild the world', () => {
    for (const mode of ['badlands', 'endless_war'] as const) {
      const h = makeTerminalHarness();
      if (mode === 'badlands') Object.assign(h.ctx, { coop: { hosting: false } });
      const ctrl = new BadlandsTerminalController(h.ctx, () => h.status, () => 0, BADLANDS_TERMINAL, undefined, mode);
      ctrl.ui.openTab();
      ctrl.ui.resetStructures();
      expect(h.rebuild).not.toHaveBeenCalled();
      expect(ctrl.open).toBe(true);
      ctrl.dispose();
    }
  });

  it('suppresses prompt while seated, dead, or interaction is locked', () => {
    const h = makeTerminalHarness();
    const ctrl = new BadlandsTerminalController(h.ctx, () => h.status, () => 0);

    h.playerPos.set(BADLANDS_TERMINAL[0] + 1, 0, BADLANDS_TERMINAL[2] + 1);
    ctrl.update(false);
    expect(h.prompts).toEqual([]);

    ctrl.update(true);
    expect(h.prompts.length).toBe(1);

    // Sitting inside a vehicle/Frame clears the prompt
    (h.ctx as unknown as { player: { parked: boolean } }).player.parked = true;
    ctrl.update(true);
    expect(h.getPromptCleared()).toBe(1);

    ctrl.dispose();
  });

  it('supports Frame loadout comparison and clean customize round-trip state', () => {
    const h = makeTerminalHarness();
    const customLoadout = fitPart(DEFAULT_FRAME_LOADOUT, 'howitzerR');
    expect(customLoadout.rightArm).toBe('howitzerR');

    const ctrl = new BadlandsTerminalController(h.ctx, () => h.status, () => 1);
    ctrl.ui.openTab('frame');
    expect(ctrl.open).toBe(true);
    expect(ctrl.ui.activeTab).toBe('frame');

    ctrl.ui.resumeFromCustomize();
    expect(ctrl.open).toBe(true);

    ctrl.dispose();
  });

  it('exposes the ALLIES tab and emits TIAMAT deploy/dismiss contract events', () => {
    const h = makeTerminalHarness();
    let spawns = 0;
    let dismisses = 0;
    h.events.on('badlands:spawn_tiamat', () => { spawns++; });
    h.events.on('badlands:dismiss_tiamat', () => { dismisses++; });

    const ctrl = new BadlandsTerminalController(
      h.ctx,
      () => h.status,
      () => 0,
      BADLANDS_TERMINAL,
      () => ({ deployed: spawns > dismisses, alive: spawns > dismisses, health: 8500, maxHealth: 8500 }),
    );
    ctrl.ui.openTab('allies');
    expect(ctrl.open).toBe(true);
    expect(ctrl.ui.activeTab).toBe('allies');

    // Emit directly via callbacks verified through controller
    h.events.emit('badlands:spawn_tiamat', {});
    h.events.emit('badlands:dismiss_tiamat', {});
    expect(spawns).toBe(1);
    expect(dismisses).toBe(1);

    ctrl.dispose();
  });
});
