import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HumanoidBone as B } from '../../../../characters/rig';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import type { EnemyInstance } from '../../../../core/gameplay';
import { BossBar } from '../../../../ui/hud/boss';
import type { HudState } from '../../../../ui/state';
import { bossHit } from '../../../../weapons/data';
import { Weapons } from '../../../../weapons/Weapons';
import { PROVOST_SEGMENTS, bossAt, miniBossAt } from '../plan';
import {
  PROVOST,
  PROVOST_LAUNCHER_HP,
  PROVOST_MAX_HIT,
  PROVOST_SCALE,
  PROVOST_SENTENCE_SPEED,
  PROVOST_SWING_TELL,
  PROVOST_TOTAL_HP,
  ProvostBrain,
  ProvostMarshalManager,
  buildChargeSheetLine,
  clampSnatchPositionClearOfWalls,
  dressMpDetailChar,
  dressProvostChar,
  findSafeSnatchDropSpot,
  measureProvostGeometry,
  numberToWords,
  setProvostCoatOff,
  setProvostLauncherBroken,
  type ProvostActionEvent,
} from './provostMarshal';
import { Comms } from '../../comms';

type BoneKey = (typeof B)[keyof typeof B];

function makeMockCharacter(): CharacterInstance {
  const root = new THREE.Group();
  const skeleton = new THREE.Group();
  root.add(skeleton);

  const boneHeights: Record<BoneKey, [number, number, number]> = {
    [B.hips]: [0, 0.96, 0],
    [B.spine]: [0, 1.12, 0],
    [B.chest]: [0, 1.34, 0],
    [B.neck]: [0, 1.56, 0],
    [B.head]: [0, 1.69, 0],
    [B.upperArmL]: [-0.22, 1.44, 0],
    [B.foreArmL]: [-0.24, 1.18, 0],
    [B.handL]: [-0.24, 0.95, 0],
    [B.upperArmR]: [0.22, 1.44, 0],
    [B.foreArmR]: [0.24, 1.18, 0],
    [B.handR]: [0.24, 0.95, 0],
    [B.thighL]: [-0.11, 0.90, 0],
    [B.shinL]: [-0.11, 0.48, 0],
    [B.footL]: [-0.11, 0.05, 0],
    [B.thighR]: [0.11, 0.90, 0],
    [B.shinR]: [0.11, 0.48, 0],
    [B.footR]: [0.11, 0.05, 0],
  };

  const bones = {} as Record<BoneKey, THREE.Object3D>;
  for (const key of Object.values(B)) {
    const o = new THREE.Object3D();
    const [x, y, z] = boneHeights[key];
    o.position.set(x, y, z);
    skeleton.add(o);
    bones[key] = o;
  }

  // Base trooper mesh spanning 1.85 m unscaled (0 -> 1.85 m)
  const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.85, 0.24));
  bodyMesh.position.set(0, 0.925, 0);
  root.add(bodyMesh);

  // Trooper gun & helmet props to verify hide/restore pool safety
  const trooperGun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.6));
  trooperGun.name = 'trooper_rifle';
  bones[B.handR].add(trooperGun);

  const trooperHelm = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.24));
  trooperHelm.name = 'trooper_helmet';
  bones[B.head].add(trooperHelm);

  const props: THREE.Object3D[] = [];
  let gripName = 'rifle';
  let stanceName = 'combat';

  return {
    root,
    bones,
    setStance(s: string) { stanceName = s; },
    setGrip(g: string) { gripName = g; },
    get stance() { return stanceName; },
    get grip() { return gripName; },
    attachProp(bone: BoneKey, obj: THREE.Object3D) {
      bones[bone].add(obj);
      props.push(obj);
    },
    clearProps() {
      for (const p of props.splice(0)) p.parent?.remove(p);
    },
  } as unknown as CharacterInstance;
}

/** Tiny DOM shim so BossBar can be exercised directly in Node Vitest without jsdom. */
function withMockDom<T>(fn: () => T): T {
  class MockEl {
    tagName: string;
    className = '';
    textContent = '';
    style: Record<string, string> = {};
    children: MockEl[] = [];
    private classes = new Set<string>();
    classList = {
      add: (c: string) => { this.classes.add(c); },
      remove: (c: string) => { this.classes.delete(c); },
      toggle: (c: string, force?: boolean) => {
        if (force === undefined) {
          if (this.classes.has(c)) this.classes.delete(c);
          else this.classes.add(c);
        } else if (force) this.classes.add(c);
        else this.classes.delete(c);
      },
      contains: (c: string) => this.classes.has(c),
    };
    constructor(tag: string) { this.tagName = tag.toUpperCase(); }
    append(...nodes: (MockEl | string)[]) {
      for (const n of nodes) {
        if (typeof n === 'string') this.textContent += n;
        else this.children.push(n);
      }
    }
    querySelectorAll(sel: string): MockEl[] {
      const cls = sel.startsWith('.') ? sel.slice(1) : sel;
      const out: MockEl[] = [];
      const walk = (el: MockEl) => {
        for (const c of el.children) {
          if (c.className.split(/\s+/).includes(cls) || c.classList.contains(cls)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel: string): MockEl | null {
      return this.querySelectorAll(sel)[0] ?? null;
    }
  }
  const prev = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: (tag: string) => new MockEl(tag),
  };
  try {
    return fn();
  } finally {
    if (prev === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = prev;
  }
}

function makeMockWeaponsCtx(): Ctx {
  return {
    combat: {},
    events: { emit() {}, on() { return () => {}; } },
    audio: { play() {}, loop() { return null; } },
    hud: { callout() {}, notify() {} },
    render: { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() },
    camera: { setZoom() {}, kick() {} },
    viewmodel: new Proxy({}, { get: () => () => {} }),
    world: { raycast: () => null, heightAt: () => 0 },
    player: { position: new THREE.Vector3(), yaw: 0, pitch: 0 },
    time: { now: 0, dt: 1 / 60, popScale() {}, pushScale() {} },
  } as unknown as Ctx;
}

describe('Stage 4B — The Provost Marshal (BOSSES.provost)', () => {
  describe('1. Strict round gating and ordinal scaling', () => {
    it('never appears on rounds 1–10, machine rounds, or Frame boss rounds', () => {
      for (let r = 1; r <= 10; r++) {
        expect(bossAt(r)).toBeNull();
        expect(miniBossAt(r)).toBeNull();
      }
      for (const mr of [14, 17, 20, 23, 26, 29, 32, 35]) {
        expect(miniBossAt(mr)).not.toBeNull();
        expect(bossAt(mr)).toBeNull();
      }
      for (const fr of [18, 30, 42, 54]) {
        expect(bossAt(fr)?.kind).toBe('capturedFrame');
      }
    });

    it('spawns on rounds 24, 36, 48 with +2 detail men and +1 drone per later ordinal', () => {
      expect(bossAt(24)).toEqual({ kind: 'provost', tier: 'titan', ordinal: 1 });
      expect(bossAt(36)).toEqual({ kind: 'provost', tier: 'titan', ordinal: 2 });
      expect(bossAt(48)).toEqual({ kind: 'provost', tier: 'titan', ordinal: 3 });

      const b1 = new ProvostBrain(1);
      const b2 = new ProvostBrain(2);
      const b3 = new ProvostBrain(3);
      expect(b1.detailCount).toBe(6);
      expect(b1.arrestDroneCount).toBe(2);
      expect(b2.detailCount).toBe(8);
      expect(b2.arrestDroneCount).toBe(3);
      expect(b3.detailCount).toBe(10);
      expect(b3.arrestDroneCount).toBe(4);
    });
  });

  describe('2. Three named health segments, <= 4% hit cap, 2.0 s stagger, HUD 3-segment bar', () => {
    it('has 3 x 2,000 HP = 6,000 total, caps every hit at 4% (240 HP), and staggers 2.0 s at each break', () => {
      expect(PROVOST_TOTAL_HP).toBe(6000);
      expect(PROVOST_MAX_HIT).toBe(240);
      expect(PROVOST_SEGMENTS).toEqual(['caution', 'arrest', 'sentence']);

      const brain = new ProvostBrain(1);
      // Instakill (9999 -> bossHit 900 -> clamped to 4% = 240 HP)
      const instaAfterBossHit = bossHit(true, 9999);
      expect(instaAfterBossHit).toBe(900);

      const first = brain.applyDamage(instaAfterBossHit);
      expect(first.dealt).toBe(240);
      expect(brain.health).toBe(5760);
      expect(brain.segment).toBe('caution');

      // Break CAUTION -> ARREST
      let brokeArrest = false;
      for (let i = 0; i < 20 && !brokeArrest; i++) {
        const res = brain.applyDamage(240);
        if (res.segmentBroke) brokeArrest = true;
      }
      expect(brokeArrest).toBe(true);
      expect(brain.health).toBe(4000);
      expect(brain.segment).toBe('arrest');
      expect(brain.action).toBe('stagger');
      expect(brain.staggerLeft).toBeCloseTo(2.0, 5);
      expect(brain.drones.length).toBe(2);
      expect(brain.coatOff).toBe(false);

      // Break ARREST -> SENTENCE
      let brokeSentence = false;
      for (let i = 0; i < 20 && !brokeSentence; i++) {
        const res = brain.applyDamage(240);
        if (res.segmentBroke) brokeSentence = true;
      }
      expect(brokeSentence).toBe(true);
      expect(brain.health).toBe(2000);
      expect(brain.segment).toBe('sentence');
      expect(brain.action).toBe('stagger');
      expect(brain.staggerLeft).toBeCloseTo(2.0, 5);
      expect(brain.coatOff).toBe(true);
      expect(brain.speed).toBe(PROVOST_SENTENCE_SPEED);
      expect(brain.speed).toBe(6);

      // Finish SENTENCE
      let killed = false;
      for (let i = 0; i < 20 && !killed; i++) {
        const res = brain.applyDamage(240);
        if (res.killed) killed = true;
      }
      expect(killed).toBe(true);
      expect(brain.health).toBe(0);
    });

    it('renders all 3 named segments (CAUTION / ARREST / SENTENCE) on HUD BossBar', () => {
      withMockDom(() => {
        const bar = new BossBar();
        const brain = new ProvostBrain(1);
        // Put Provost midway through ARREST
        for (let i = 0; i < 12; i++) brain.applyDamage(240);

        const mockBoss = {
          id: 'trooper',
          alive: true,
          isBoss: true,
          displayName: 'Provost Marshal',
          health: brain.health,
          maxHealth: brain.maxHealth,
          armor: 0,
          bossSegments: brain.hudSegments(),
        } as unknown as EnemyInstance;

        bar.update({ enemies: [mockBoss] } as unknown as HudState, 0.016);
        const root = bar.el as unknown as {
          querySelector(s: string): { textContent: string; style: Record<string, string>; classList: { contains(c: string): boolean } } | null;
          querySelectorAll(s: string): {
            querySelector(s: string): { textContent: string } | null;
            classList: { contains(c: string): boolean };
          }[];
        };

        expect(root.querySelector('.bs-name')?.textContent).toBe('Provost Marshal');
        const segs = root.querySelectorAll('.bs-seg');
        expect(segs.length).toBe(3);
        expect(segs.map(s => s.querySelector('.bs-seg-label')?.textContent)).toEqual(['CAUTION', 'ARREST', 'SENTENCE']);
        expect(segs[0]!.classList.contains('broken')).toBe(true);
        expect(segs[1]!.classList.contains('active')).toBe(true);
        expect(segs[2]!.classList.contains('broken')).toBe(false);
        expect(root.querySelector('.bs-segs')?.style.display).toBe('flex');
        expect(root.querySelector('.bs-bar')?.style.display).toBe('none');

        // Single-bar boss still uses classic bar cleanly once Provost is gone
        mockBoss.alive = false;
        const singleBoss = {
          id: 'juggernaut',
          alive: true,
          isBoss: true,
          displayName: 'Juggernaut',
          health: 1500,
          maxHealth: 3000,
          armor: 200,
        } as unknown as EnemyInstance;
        bar.update({ enemies: [singleBoss] } as unknown as HudState, 0.016);
        expect(root.querySelector('.bs-segs')?.style.display).toBe('none');
        expect(root.querySelector('.bs-bar')?.style.display).toBe('block');
      });
    });
  });

  describe('3. Four original moves + SENTENCE line swing & breakable launcher', () => {
    it('enforces every tell >= 0.5 s across all moves', () => {
      expect(PROVOST.minTell).toBe(0.5);
      expect(PROVOST.baton.crackle).toBeGreaterThanOrEqual(0.5);
      expect(PROVOST.cuffShot.tell).toBeGreaterThanOrEqual(0.5);
      expect(PROVOST.confiscation.tell).toBeGreaterThanOrEqual(0.5);
      expect(PROVOST.drones.lineAhead).toBeGreaterThanOrEqual(0.5);
      expect(PROVOST_SWING_TELL).toBeGreaterThanOrEqual(0.5);
    });

    it.each(['behind', 'cover'])('evading all three swings exposes the Marshal (%s)', escape => {
      const brain = new ProvostBrain(1);
      const io = {
        bossPos: new THREE.Vector3(), playerPos: new THREE.Vector3(0, 0, 2),
        playerHealth: 100, playerHoldingGun: false, hasLos: true,
        findSafeDropSpot: () => new THREE.Vector3(),
        onPlayerDamage: () => { throw new Error('hit outside the swing'); },
      };
      brain.batonCd = 0;
      brain.step(0.02, io);
      expect(brain.action).toBe('batonTell');
      if (escape === 'behind') io.playerPos.z = -2;
      else io.hasLos = false;
      for (let n = 0; n < 80; n++) brain.step(0.02, io);
      expect(brain.batonSwingIndex).toBe(3);
      expect(brain.cuff.active).toBe(false);
      expect(brain.applyDamage(80).dealt).toBe(120);
      expect(brain.applyDamage(200).dealt).toBe(240);
    });

    it('delivers stage breaks that happened between steps exactly once', () => {
      const brain = new ProvostBrain(1);
      const heard: string[] = [];
      for (let i = 0; i < 9; i++) brain.applyDamage(240);
      for (let n = 0; n < 5; n++) brain.step(0.02, {
        bossPos: new THREE.Vector3(), playerPos: new THREE.Vector3(0, 0, 5),
        playerHealth: 100, playerHoldingGun: false, hasLos: false,
        findSafeDropSpot: () => new THREE.Vector3(),
        onActionEvent: ev => heard.push(ev.type),
      });
      expect(heard.filter(type => type === 'segmentBreak')).toHaveLength(1);
    });

    it('Baton: 3 swings in 1.4 s (18, 18, 30) within 2.6 m, 3rd cuffs; SENTENCE does 40 x3 + strips 100 armor', () => {
      const brain = new ProvostBrain(1);
      const bossPos = new THREE.Vector3(0, 0, 0);
      const playerPos = new THREE.Vector3(0, 0, 2.0); // within 2.6 m
      const hits: { dmg: number; armor: number; at: number }[] = [];

      brain.startBaton();
      expect(brain.action).toBe('batonTell');

      const startAt = brain.now;
      let tellEndedAt = -1;
      // Run until the single baton combo completes and returns to idle
      for (let step = 0; step < 120; step++) {
        const prevAction = brain.action;
        brain.step(0.02, {
          bossPos,
          playerPos,
          playerHealth: 100,
          playerHoldingGun: false,
          hasLos: true,
          findSafeDropSpot: () => new THREE.Vector3(20, 0, 0),
          onPlayerDamage: (dmg, armor = 0) => hits.push({ dmg, armor, at: brain.now }),
        });
        if (prevAction === 'batonTell' && brain.action === 'batonSwing') {
          tellEndedAt = brain.now;
        }
        if (prevAction === 'batonSwing' && brain.action === 'idle') break;
      }

      expect(tellEndedAt - startAt).toBeGreaterThanOrEqual(0.5 - 1e-4);
      expect(hits.map(h => h.dmg)).toEqual([18, 18, 30]);
      expect(hits[2]!.at - hits[0]!.at).toBeLessThanOrEqual(1.45);
      expect(brain.cuff.active).toBe(true);

      // SENTENCE two-handed baton: 40 per swing + 100 armor strip on full 3-hit combo
      const sentBrain = new ProvostBrain(1);
      for (let i = 0; i < 20 && sentBrain.segment !== 'sentence'; i++) sentBrain.applyDamage(240);
      expect(sentBrain.segment).toBe('sentence');
      for (let i = 0; i < 110; i++) {
        sentBrain.step(0.02, {
          bossPos,
          playerPos: new THREE.Vector3(0, 0, 40),
          playerHealth: 100,
          playerHoldingGun: false,
          hasLos: false,
          findSafeDropSpot: () => new THREE.Vector3(20, 0, 0),
        });
      }
      const sHits: { dmg: number; armor: number }[] = [];
      sentBrain.startBaton();
      for (let step = 0; step < 120; step++) {
        const prev = sentBrain.action;
        sentBrain.step(0.02, {
          bossPos,
          playerPos,
          playerHealth: 100,
          playerHoldingGun: false,
          hasLos: true,
          findSafeDropSpot: () => new THREE.Vector3(20, 0, 0),
          onPlayerDamage: (dmg, armor = 0) => sHits.push({ dmg, armor }),
        });
        if (prev === 'batonSwing' && sentBrain.action === 'idle') break;
      }
      expect(sHits.map(h => h.dmg)).toEqual([40, 40, 40]);
      expect(sHits[2]!.armor).toBe(100);
    });

    it('Cuff shot: 0.6 s locked non-tracking sightline, 30 m reach, 2.0 s dash lock + 16 m/s reel on hit, 2.5 s re-spool on miss', () => {
      // Hit case: stationary target at 18 m
      const hitBrain = new ProvostBrain(1);
      const bossPos = new THREE.Vector3(0, 0, 0);
      const targetPos = new THREE.Vector3(0, 0, 18);
      hitBrain.startCuffShot(new THREE.Vector3(0, 1.35, 0), new THREE.Vector3(0, 1.0, 18));
      const lockedDir = hitBrain.cuffDir.clone();

      let reelMoved = 0;
      let sawReel = false;
      for (let i = 0; i < 140; i++) {
        const prev = bossPos.clone();
        hitBrain.step(0.02, {
          bossPos,
          playerPos: targetPos,
          playerHealth: 100,
          playerHoldingGun: false,
          hasLos: true,
          findSafeDropSpot: () => new THREE.Vector3(20, 0, 0),
          onBossMove: p => {
            bossPos.copy(p);
            if (hitBrain.action === 'cuffReel') {
              sawReel = true;
              reelMoved += prev.distanceTo(p);
            }
          },
        });
        if (hitBrain.action === 'cuffTell') {
          expect(hitBrain.cuffDir.distanceTo(lockedDir)).toBeLessThan(1e-5);
        }
      }
      expect(hitBrain.dashLocked).toBe(true);
      expect(sawReel).toBe(true);
      expect(reelMoved).toBeGreaterThan(10);
      expect(bossPos.distanceTo(targetPos)).toBeLessThan(3.5);

      // Miss case: target side-steps 3.5 m perpendicular during the 0.6 s tell -> 2.5 s re-spool opening
      const missBrain = new ProvostBrain(1);
      const bossPos2 = new THREE.Vector3(0, 0, 0);
      const dodgePos = new THREE.Vector3(0, 0, 16);
      missBrain.startCuffShot(new THREE.Vector3(0, 1.35, 0), new THREE.Vector3(0, 1.0, 16));
      let enteredRespool = false;
      let maxRespool = 0;
      for (let i = 0; i < 200; i++) {
        if (i === 10) dodgePos.set(3.5, 0, 16); // side-step on the click
        missBrain.step(0.02, {
          bossPos: bossPos2,
          playerPos: dodgePos,
          playerHealth: 100,
          playerHoldingGun: false,
          hasLos: true,
          findSafeDropSpot: () => new THREE.Vector3(20, 0, 0),
        });
        if (missBrain.action === 'respool') {
          enteredRespool = true;
          maxRespool = Math.max(maxRespool, missBrain.respoolLeft);
        }
      }
      expect(enteredRespool).toBe(true);
      expect(maxRespool).toBeGreaterThanOrEqual(2.45);
      expect(missBrain.dashLocked).toBe(false);
    });

    it('Confiscation: 0.5 s tell within 3.0 m knocks ONLY the held weapon 6–10 m away and never touches holstered guns', () => {
      const brain = new ProvostBrain(1);
      const bossPos = new THREE.Vector3(0, 0, 0);
      const playerPos = new THREE.Vector3(0, 0, 2.2);
      const throws: { dir: THREE.Vector3; dist: number }[] = [];

      brain.startConfiscation();
      for (let i = 0; i < 60; i++) {
        brain.step(0.02, {
          bossPos,
          playerPos,
          playerHealth: 100,
          playerHoldingGun: true,
          hasLos: true,
          findSafeDropSpot: () => new THREE.Vector3(20, 0, 0),
          onConfiscate: (dir, dist) => throws.push({ dir: dir.clone(), dist }),
        });
      }
      expect(throws.length).toBe(1);
      expect(throws[0]!.dist).toBeGreaterThanOrEqual(6);
      expect(throws[0]!.dist).toBeLessThanOrEqual(10);

      // Verify Weapons.confiscateHeld() drops ONLY active gun, preserves holstered guns, and receive() restores it
      const weapons = new Weapons(makeMockWeaponsCtx());
      const ownedBefore = [...(weapons as unknown as { owned: Set<string> }).owned];
      expect(ownedBefore.length).toBeGreaterThanOrEqual(2);
      const activeBefore = weapons.current;

      const dropped = weapons.confiscateHeld();
      expect(dropped).not.toBeNull();
      expect(dropped?.weapon).toBe(activeBefore);
      const ownedAfter = [...(weapons as unknown as { owned: Set<string> }).owned];
      expect(ownedAfter.length).toBe(ownedBefore.length - 1);
      for (const other of ownedBefore) {
        if (other !== activeBefore) expect(ownedAfter).toContain(other);
      }

      // Walking back over the dropped gun restores it cleanly
      weapons.receive(dropped!);
      expect([...(weapons as unknown as { owned: Set<string> }).owned]).toContain(activeBefore);

      // Even if a player holds only one firearm + melee, confiscateHeld switches them to melee cleanly
      while (true) {
        const next = weapons.confiscateHeld();
        if (!next) break;
      }
      expect(weapons.current).toBe('sword');
    });

    it('The Snatch: 2 melee presses break cuffs 100/100 times; otherwise lifts 25 m, drops >= 15 m away for 50 non-lethal damage, camera never in wall', () => {
      // 100 / 100 cuff break test
      let brokeCount = 0;
      for (let trial = 0; trial < 100; trial++) {
        const b = new ProvostBrain(1);
        expect(b.applyCuffs()).toBe(true);
        expect(b.cuff.active).toBe(true);
        expect(b.pressMeleeToBreakCuffs()).toBe(false); // 1st press
        expect(b.pressMeleeToBreakCuffs()).toBe(true);  // 2nd press breaks!
        expect(b.cuff.active).toBe(false);
        brokeCount++;
      }
      expect(brokeCount).toBe(100);

      // Teammate shooting line or drone frees player mid-snatch
      const coopBrain = new ProvostBrain(1);
      coopBrain.applyCuffs();
      for (let i = 0; i < 90; i++) {
        coopBrain.step(0.02, {
          bossPos: new THREE.Vector3(0, 0, 0),
          playerPos: new THREE.Vector3(2, 0, 0),
          playerHealth: 100,
          playerHoldingGun: false,
          hasLos: true,
          findSafeDropSpot: () => new THREE.Vector3(22, 0, 0),
        });
      }
      expect(coopBrain.cuff.snatching).toBe(true);
      expect(coopBrain.damageSnatchLine(PROVOST.drones.health)).toBe(true);
      expect(coopBrain.cuff.snatching).toBe(false);
      expect(coopBrain.cuff.active).toBe(false);

      // Full snatch ride with low player HP (25 HP) -> lifts 25 m, lands >= 15 m away, non-lethal (clamped >= 1 HP)
      const snatchBrain = new ProvostBrain(1);
      const startPos = new THREE.Vector3(0, 0, 0);
      const dropTarget = findSafeSnatchDropSpot(
        makeMockWeaponsCtx(),
        startPos,
        new THREE.Vector3(18, 0, 6),
      );
      expect(dropTarget.distanceTo(startPos)).toBeGreaterThanOrEqual(15);

      snatchBrain.applyCuffs();
      let maxY = 0;
      let playerHp = 25;
      let droppedAt: THREE.Vector3 | null = null;
      let droppedDamage = 0;
      for (let i = 0; i < 320; i++) {
        snatchBrain.step(0.02, {
          bossPos: new THREE.Vector3(12, 0, 12),
          playerPos: startPos,
          playerHealth: playerHp,
          playerHoldingGun: false,
          hasLos: false,
          findSafeDropSpot: () => dropTarget,
          onPlayerCarry: pos => { maxY = Math.max(maxY, pos.y); },
          onPlayerDrop: (pos, dmg) => {
            droppedAt = pos.clone();
            droppedDamage = dmg;
            playerHp = Math.max(1, playerHp - dmg);
          },
        });
      }
      expect(maxY).toBeGreaterThanOrEqual(24.5);
      expect(droppedAt).not.toBeNull();
      expect(droppedAt!.distanceTo(startPos)).toBeGreaterThanOrEqual(15);
      expect(droppedDamage).toBe(24); // clamped from 50 so 25 HP -> 1 HP
      expect(playerHp).toBe(1); // fall NEVER kills on its own!
      expect(ProvostBrain.nonLethalFallDamage(80)).toEqual({ damage: 50, hpAfter: 30 });
      expect(ProvostBrain.nonLethalFallDamage(25)).toEqual({ damage: 24, hpAfter: 1 });
      expect(ProvostBrain.nonLethalFallDamage(1)).toEqual({ damage: 0, hpAfter: 1 });

      // Wall-clearance clamp keeps camera out of walls
      const wallRay = (origin: THREE.Vector3, dir: THREE.Vector3, maxD: number) => {
        if (dir.x > 0.5 && origin.x < 2.0 && origin.x + maxD >= 2.0) {
          return { distance: 2.0 - origin.x, normal: new THREE.Vector3(-1, 0, 0), point: new THREE.Vector3(2.0, origin.y, origin.z) };
        }
        return null;
      };
      const clamped = clampSnatchPositionClearOfWalls(
        { physics: { raycast: wallRay } } as unknown as Ctx,
        new THREE.Vector3(1.85, 5, 0),
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(),
      );
      expect(clamped.x).toBeLessThanOrEqual(1.31);
    });

    it('ARREST drones pass every 9.0 s each with 1.2 s line ahead and die to 60 damage', () => {
      const brain = new ProvostBrain(1);
      for (let i = 0; i < 12 && brain.segment !== 'arrest'; i++) brain.applyDamage(240);
      expect(brain.segment).toBe('arrest');
      expect(brain.drones.length).toBe(2);

      // Measure pass intervals and telegraph durations over 45 seconds
      const events: ProvostActionEvent[] = [];
      const passStarts = new Map<number, number[]>();
      const telegraphStarts = new Map<number, number>();
      const telegraphDurations: number[] = [];

      for (let i = 0; i < 2250; i++) {
        brain.step(0.02, {
          bossPos: new THREE.Vector3(0, 0, 0),
          playerPos: new THREE.Vector3(10, 0, 10),
          playerHealth: 100,
          playerHoldingGun: false,
          hasLos: false,
          findSafeDropSpot: () => new THREE.Vector3(30, 0, 10),
          onActionEvent: ev => {
            events.push(ev);
            if (ev.type === 'droneTelegraph' && ev.droneId !== undefined) {
              telegraphStarts.set(ev.droneId, ev.at);
              const list = passStarts.get(ev.droneId) ?? [];
              list.push(ev.at);
              passStarts.set(ev.droneId, list);
            }
            if (ev.type === 'dronePass' && ev.droneId !== undefined) {
              const t0 = telegraphStarts.get(ev.droneId);
              if (t0 !== undefined) telegraphDurations.push(ev.at - t0);
            }
          },
        });
      }

      expect(telegraphDurations.length).toBeGreaterThanOrEqual(4);
      for (const dur of telegraphDurations) {
        expect(dur).toBeGreaterThanOrEqual(1.18);
      }
      for (const [, times] of passStarts) {
        expect(times.length).toBeGreaterThanOrEqual(2);
        for (let j = 1; j < times.length; j++) {
          const gap = times[j]! - times[j - 1]!;
          expect(gap).toBeGreaterThanOrEqual(8.8);
        }
      }

      // Drone dies cleanly to 60 damage
      const drone = brain.drones[0]!;
      expect(brain.damageDrone(drone, 30)).toBe(false);
      expect(drone.alive).toBe(true);
      expect(brain.damageDrone(drone, 30)).toBe(true);
      expect(drone.alive).toBe(false);
    });

    it('SENTENCE: line swing reaches catwalks/roofs, and shooting off the left launcher arm permanently disables cuff shots and line swing', () => {
      const brain = new ProvostBrain(1);
      for (let i = 0; i < 20 && brain.segment !== 'sentence'; i++) brain.applyDamage(240);
      expect(brain.segment).toBe('sentence');
      expect(brain.coatOff).toBe(true);
      expect(brain.launcherBroken).toBe(false);

      // Clear stagger
      for (let i = 0; i < 110; i++) {
        brain.step(0.02, {
          bossPos: new THREE.Vector3(0, 0, 0),
          playerPos: new THREE.Vector3(12, 4.5, 0),
          playerHealth: 100,
          playerHoldingGun: false,
          hasLos: true,
          findSafeDropSpot: () => new THREE.Vector3(24, 0, 0),
        });
      }

      // Trigger line swing up to elevated catwalk
      const bossPos = new THREE.Vector3(0, 0, 0);
      const roofAnchor = new THREE.Vector3(12, 4.5, 0);
      brain.startLineSwing(bossPos, roofAnchor);
      expect(brain.action).toBe('lineSwingTell');
      for (let i = 0; i < 120; i++) {
        brain.step(0.02, {
          bossPos,
          playerPos: roofAnchor,
          playerHealth: 100,
          playerHoldingGun: false,
          hasLos: true,
          findSafeDropSpot: () => new THREE.Vector3(24, 0, 0),
          onBossMove: p => bossPos.copy(p),
        });
      }
      expect(bossPos.y).toBeGreaterThan(3.5);

      // Shoot off left launcher arm (360 HP)
      const r1 = brain.applyDamage(200, 'armL');
      expect(r1.launcherBroke).toBe(false);
      const r2 = brain.applyDamage(PROVOST_LAUNCHER_HP, 'forearmL');
      expect(r2.launcherBroke).toBe(true);
      expect(brain.launcherBroken).toBe(true);

      // Cuff shots and line swings are permanently disabled!
      expect(brain.startCuffShot(new THREE.Vector3(0, 1.4, 0), new THREE.Vector3(0, 1, 15))).toBe(false);
      expect(brain.startLineSwing(bossPos, new THREE.Vector3(20, 5, 0))).toBe(false);
    });
  });

  describe('4. Fairness lock: 0 violations of takeGap (3.0 s) in a 10-minute run', () => {
    it('maintains 0 takeGap violations across 600 s of continuous combat', () => {
      const brain = new ProvostBrain(1);
      // Enter ARREST immediately so drones + baton + cuff shot + confiscation all compete for takes
      for (let i = 0; i < 10 && brain.segment !== 'arrest'; i++) brain.applyDamage(240);

      const bossPos = new THREE.Vector3(0, 0, 0);
      const playerPos = new THREE.Vector3(0, 0, 2.1);

      const dt = 0.05;
      const totalSteps = Math.round(600 / dt); // 10 full minutes
      for (let i = 0; i < totalSteps; i++) {
        const dist = (i % 120) < 60 ? 2.1 : 14.0;
        playerPos.set(Math.sin(i * 0.03) * dist, 0, Math.cos(i * 0.03) * dist);

        if (brain.cuff.active && brain.cuff.elapsed > 0.6 && (i % 3 === 0)) {
          brain.pressMeleeToBreakCuffs();
          brain.pressMeleeToBreakCuffs();
        }

        brain.step(dt, {
          bossPos,
          playerPos,
          playerHealth: 100,
          playerHoldingGun: true,
          hasLos: true,
          findSafeDropSpot: p => new THREE.Vector3(p.x + 18, 0, p.z),
          onBossMove: p => bossPos.copy(p),
        });
      }

      expect(brain.takeLog.length).toBeGreaterThan(20);
      expect(brain.takeViolations).toBe(0);
      for (let i = 1; i < brain.takeLog.length; i++) {
        const gap = brain.takeLog[i]!.at - brain.takeLog[i - 1]!.at;
        expect(gap).toBeGreaterThanOrEqual(PROVOST.takeGap - 1e-4);
      }
    });
  });

  describe('5. Bot benchmarks (Stage 4B finish line)', () => {
    it('side-stepping bot avoids >= 8 of 10 cuff shots', () => {
      let avoided = 0;
      for (let shot = 0; shot < 10; shot++) {
        const brain = new ProvostBrain(1);
        const bossPos = new THREE.Vector3(0, 0, 0);
        const dist = 10 + shot * 1.8; // 10 m to 26.2 m
        const playerPos = new THREE.Vector3(0, 0, dist);
        const side = shot % 2 === 0 ? 1 : -1;
        brain.startCuffShot(new THREE.Vector3(0, 1.35, 0), new THREE.Vector3(0, 1.0, dist));

        let tellElapsed = 0;
        for (let step = 0; step < 120; step++) {
          const dt = 0.02;
          // Bot reacts 0.15 s after click and strafes sideways at 6.5 m/s
          if (tellElapsed >= 0.15 && tellElapsed <= 0.75) {
            playerPos.x += side * 6.5 * dt;
          }
          tellElapsed += dt;
          brain.step(dt, {
            bossPos,
            playerPos,
            playerHealth: 100,
            playerHoldingGun: false,
            hasLos: true,
            findSafeDropSpot: () => new THREE.Vector3(20, 0, 0),
          });
        }
        if (!brain.dashLocked) avoided++;
      }
      expect(avoided).toBeGreaterThanOrEqual(8);
    });

    it('non-dodging bot dies within 60 s', () => {
      const brain = new ProvostBrain(1);
      const bossPos = new THREE.Vector3(0, 0, 0);
      const playerPos = new THREE.Vector3(0, 0, 12);
      let playerHp = 100;
      let elapsed = 0;

      while (playerHp > 0 && elapsed < 60) {
        const dt = 0.02;
        elapsed += dt;
        if (brain.action === 'idle') {
          const toP = new THREE.Vector3().subVectors(playerPos, bossPos);
          toP.y = 0;
          if (toP.length() > 1.8) {
            toP.normalize().multiplyScalar(brain.speed * dt);
            bossPos.add(toP);
          }
        }
        brain.step(dt, {
          bossPos,
          playerPos,
          playerHealth: playerHp,
          playerHoldingGun: true,
          hasLos: true,
          findSafeDropSpot: p => new THREE.Vector3(p.x + 18, 0, p.z),
          onBossMove: p => bossPos.copy(p),
          onPlayerDamage: (dmg, _armor, nonLethal) => {
            playerHp = nonLethal ? Math.max(1, playerHp - dmg) : Math.max(0, playerHp - dmg);
          },
          onPlayerDrop: pos => playerPos.copy(pos),
        });
      }

      expect(playerHp).toBe(0);
      expect(elapsed).toBeLessThan(60);
    });

    it('dodging bot with round-24 shop kit finishes Provost in 120–240 s; starter-gun bot can also finish him', () => {
      function runDodgingBot(effectiveDps: number, burstRatio: number): { elapsed: number; won: boolean; hpLeft: number } {
        const brain = new ProvostBrain(1);
        const bossPos = new THREE.Vector3(0, 0, 0);
        const playerPos = new THREE.Vector3(0, 0, 14);
        let playerHp = 100;
        let elapsed = 0;
        let shotAccum = 0;
        let droneFocusCd = 0;

        while (brain.health > 0 && playerHp > 0 && elapsed < 600) {
          const dt = 0.05;
          elapsed += dt;
          droneFocusCd = Math.max(0, droneFocusCd - dt);

          // Bot kites outside baton reach (~12 m) and side-steps on cuff tell
          const toBoss = new THREE.Vector3().subVectors(bossPos, playerPos);
          toBoss.y = 0;
          const dist = toBoss.length();
          if (brain.action === 'cuffTell') {
            const perp = new THREE.Vector3(-toBoss.z, 0, toBoss.x).normalize();
            playerPos.addScaledVector(perp, 6.8 * dt);
          } else if (dist < 11) {
            playerPos.addScaledVector(toBoss.normalize(), -5.5 * dt);
          } else if (dist > 18) {
            playerPos.addScaledVector(toBoss.normalize(), 4.5 * dt);
          }

          if (brain.cuff.active) {
            brain.pressMeleeToBreakCuffs();
            brain.pressMeleeToBreakCuffs();
          }

          if (brain.action === 'idle') {
            const step = new THREE.Vector3().subVectors(playerPos, bossPos);
            step.y = 0;
            if (step.length() > 1.8) {
              step.normalize().multiplyScalar(brain.speed * dt);
              bossPos.add(step);
            }
          }

          brain.step(dt, {
            bossPos,
            playerPos,
            playerHealth: playerHp,
            playerHoldingGun: true,
            hasLos: true,
            findSafeDropSpot: p => new THREE.Vector3(p.x + 18, 0, p.z),
            onBossMove: p => bossPos.copy(p),
            onPlayerDamage: (dmg, _armor, nonLethal) => {
              playerHp = nonLethal ? Math.max(1, playerHp - dmg) : Math.max(0, playerHp - dmg);
            },
          });

          const liveDrone = brain.drones.find(d => d.alive);
          if (liveDrone && droneFocusCd <= 0) {
            brain.damageDrone(liveDrone, effectiveDps * dt);
            if (!liveDrone.alive) droneFocusCd = 1.0;
          } else {
            const uptime = brain.action === 'respool' || brain.action === 'stagger' ? 1.0 : burstRatio;
            shotAccum += effectiveDps * uptime * dt;
            if (shotAccum >= 45) {
              const hit = Math.min(shotAccum, 180);
              shotAccum = 0;
              brain.applyDamage(hit, brain.segment === 'sentence' && !brain.launcherBroken ? 'armL' : 'chest');
            }
          }
        }
        return { elapsed, won: brain.health <= 0 && playerHp > 0, hpLeft: playerHp };
      }

      // R24 shop kit (bursting rifle/shotgun with realistic movement/reloads/detail pauses: ~60 sustained DPS, 45% kiting uptime)
      const r24 = runDodgingBot(60, 0.45);
      expect(r24.won).toBe(true);
      expect(r24.elapsed).toBeGreaterThanOrEqual(120);
      expect(r24.elapsed).toBeLessThanOrEqual(240);

      // Starter-gun-only bot (~32 DPS, 40% kiting uptime): slower, still finishes cleanly
      const starter = runDodgingBot(32, 0.40);
      expect(starter.won).toBe(true);
      expect(starter.elapsed).toBeGreaterThan(r24.elapsed);
      expect(starter.elapsed).toBeLessThan(600);
    });
  });

  describe('6. Real run-record voice lines & Stage 4W dialogue bank', () => {
    it('reads real kill & prisoner numbers cleanly in English words and switches line for replacements', () => {
      expect(numberToWords(0)).toBe('zero');
      expect(numberToWords(19)).toBe('nineteen');
      expect(numberToWords(412)).toBe('four hundred and twelve');
      expect(numberToWords(1205)).toBe('one thousand, two hundred and five');

      expect(buildChargeSheetLine(412, 19, 1)).toBe(
        'Four hundred and twelve counts. Nineteen of them prisoners. You do not have to say anything.',
      );
      expect(buildChargeSheetLine(520, 24, 2)).toContain('The post of Provost Marshal has been filled.');
    });

    it('provides a complete, valid Stage 4W dialogue bank in tools/voice/ot-4b-provost-lines.json', () => {
      const path = resolve(process.cwd(), 'tools/voice/ot-4b-provost-lines.json');
      const bank = JSON.parse(readFileSync(path, 'utf8')) as {
        stage: string;
        boss: string;
        rows: { id: string; layer: string; text: string; speaker_role?: string }[];
      };
      expect(bank.stage).toBe('4B');
      expect(bank.boss).toBe('provostMarshal');
      expect(bank.rows.length).toBeGreaterThanOrEqual(30);

      const texts = bank.rows.map(r => r.text);
      expect(texts).toContain('Provost Marshal, he is yours. I want him alive if it is convenient. It need not be convenient.');
      expect(texts).toContain('The post of Provost Marshal has been filled.');
      expect(texts).toContain('That is evidence.');
      expect(bank.rows.some(r => r.layer === 'cut_off')).toBe(true);
      expect(bank.rows.some(r => r.layer === 'squad_reaction')).toBe(true);
      expect(bank.rows.some(r => r.layer === 'exchange')).toBe(true);
      for (const row of bank.rows) {
        expect(row.text.length).toBeLessThanOrEqual(110);
      }
    });
  });

  describe('7. Visual Hero Rig (1.95 m coat/helmet/baton/launcher) & pool-safe releaseHook', () => {
    it('builds a 1.95 m human silhouette, toggles greatcoat in SENTENCE, breaks launcher, and cleans up on pool release', () => {
      const char = makeMockCharacter();
      const rig = dressProvostChar(char);
      const m = measureProvostGeometry(char);

      expect(PROVOST_SCALE).toBeCloseTo(1.95 / 1.85, 4);
      expect(m.totalHeight).toBeGreaterThanOrEqual(1.90);
      expect(m.totalHeight).toBeLessThanOrEqual(2.20);
      expect(m.coatVisible).toBe(true);
      expect(m.launcherVisible).toBe(true);
      expect(m.hasClearVisor).toBe(true);
      expect(m.hasShockBaton).toBe(true);

      // Coat starts ON, under-tunic hidden
      const coatGroups = [
        rig.greatcoatTorso,
        rig.greatcoatSkirtPelvis,
        rig.greatcoatSkirtL,
        rig.greatcoatSkirtR,
        rig.greatcoatSleeveUpperL,
        rig.greatcoatSleeveUpperR,
        rig.greatcoatSleeveForeL,
        rig.greatcoatSleeveForeR,
      ];
      const underGroups = [rig.underTunic, rig.underBelt];
      expect(coatGroups.every(p => p.visible)).toBe(true);
      expect(underGroups.every(p => p.visible)).toBe(true);

      // Entering SENTENCE sheds greatcoat cleanly, leaving under-tunic & Sam Browne belt exposed
      setProvostCoatOff(char, true);
      expect(coatGroups.every(p => !p.visible)).toBe(true);
      expect(underGroups.every(p => p.visible)).toBe(true);

      // Shooting off launcher hides intact housing and shows broken remnant
      expect(rig.launcherGroup.visible).toBe(true);
      expect(rig.launcherRemnant.visible).toBe(false);
      setProvostLauncherBroken(char, true);
      expect(rig.launcherGroup.visible).toBe(false);
      expect(rig.launcherRemnant.visible).toBe(true);

      // Pool releaseHook restores scale = 1 and base trooper meshes
      const releaseHook = (char as unknown as { releaseHook?: (inst: CharacterInstance) => void }).releaseHook;
      expect(typeof releaseHook).toBe('function');
      releaseHook?.(char);
      expect(char.root.scale.x).toBe(1);
      expect(char.root.scale.y).toBe(1);

      // MP shield detail dresses cleanly without throwing and restores on release
      const detailChar = makeMockCharacter();
      dressMpDetailChar(detailChar);
      expect(detailChar.bones[B.head].children.some(c => c.name === 'mp_detail_helmet')).toBe(true);
      expect(detailChar.bones[B.handL].children.some(c => c.name === 'mp_detail_shield')).toBe(true);
      (detailChar as unknown as { releaseHook?: (inst: CharacterInstance) => void }).releaseHook?.(detailChar);
    });
  });

  describe('8. Performance budget (< 2 ms/frame)', () => {
    it('updates ProvostBrain + ARREST drones + snatch state well under 2 ms/frame', () => {
      const brain = new ProvostBrain(2); // 3 ARREST drones
      for (let i = 0; i < 10 && brain.segment !== 'arrest'; i++) brain.applyDamage(240);
      const bossPos = new THREE.Vector3(0, 0, 0);
      const playerPos = new THREE.Vector3(10, 0, 5);

      const frames = 1000;
      const t0 = performance.now();
      for (let i = 0; i < frames; i++) {
        playerPos.x = Math.cos(i * 0.05) * 12;
        playerPos.z = Math.sin(i * 0.05) * 12;
        brain.step(1 / 60, {
          bossPos,
          playerPos,
          playerHealth: 100,
          playerHoldingGun: true,
          hasLos: true,
          findSafeDropSpot: p => new THREE.Vector3(p.x + 18, 0, p.z),
          onBossMove: p => bossPos.copy(p),
        });
      }
      const avgMs = (performance.now() - t0) / frames;
      expect(avgMs).toBeLessThan(2.0);
    });
  });

  describe('9. His radio', () => {
    it('speaks through the real feed: the words, no man on the map, and who is heard', () => {
      const lines: { text: string; speaker: string | null }[] = [];
      const ctx = { events: { on: () => () => {}, emit: (_n: string, l: { text: string; speaker: string | null }) => lines.push({ text: l.text, speaker: l.speaker }) } };
      // The Outpost's own relay on the least it reads: round 24 threw here and was abandoned half started.
      const comms = Object.assign(Object.create(Comms.prototype) as Comms, {
        w: { now: 1, ctx, player: { position: new THREE.Vector3() } },
        line: { position: new THREE.Vector3() },
        talks: new Map(),
        relayVoice: 0,
      });
      const manager = new ProvostMarshalManager(ctx as unknown as Ctx, { comms } as never, {} as never);
      (manager as unknown as { sayComms(speaker: string, text: string): void }).sayComms('PROVOST MARSHAL', 'Hands where I can see them.');
      expect(lines).toEqual([{ text: 'Hands where I can see them.', speaker: 'PROVOST MARSHAL' }]);
    });
  });
});
