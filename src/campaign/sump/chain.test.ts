import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SUMP_CALLS,
  SUMP_CHAIN_KEY,
  SUMP_CONTRACTS,
  SUMP_FORM_REF,
  SUMP_MAPS,
  SUMP_SERAPHIM_SEEDED_KEY,
} from './ids';
import {
  SUMP_CURTAIN_ID,
  SUMP_HANDOFF_CURTAINS,
  SUMP_INITIAL_BAILIFFS,
  SUMP_PARTS,
  VAT_STATS_BANDS,
  advanceSumpPart,
  buildSumpSearch,
  clearSeraphimSeeded,
  clearSumpChain,
  completeSumpMission,
  getVatStatsBand,
  hideSumpCurtain,
  isSeraphimSeeded,
  loadSumpChain,
  markSeraphimSeeded,
  recordSumpKill,
  recordSumpLimbSever,
  resolveSumpPartIndex,
  saveSumpChain,
  setSumpBailiffsAlive,
  showSumpCurtain,
  startSumpChain,
  transitionToSumpPart,
  type SumpChainState,
} from './chain';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => { map.delete(k); },
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
}

interface FakeEl {
  tagName: string;
  id: string;
  textContent: string | null;
  style: Record<string, string>;
  attributes: Record<string, string>;
  children: FakeEl[];
  parent: FakeEl | null;
  setAttribute: (k: string, v: string) => void;
  getAttribute: (k: string) => string | null;
  appendChild: (child: FakeEl) => FakeEl;
  remove: () => void;
}

function createFakeDom() {
  const byId = new Map<string, FakeEl>();

  const makeEl = (tag: string): FakeEl => {
    const el: FakeEl = {
      tagName: tag.toUpperCase(),
      id: '',
      textContent: '',
      style: {},
      attributes: {},
      children: [],
      parent: null,
      setAttribute(k, v) {
        this.attributes[k] = v;
      },
      getAttribute(k) {
        return this.attributes[k] ?? null;
      },
      appendChild(child) {
        child.parent = this;
        this.children.push(child);
        if (child.id) byId.set(child.id, child);
        return child;
      },
      remove() {
        if (this.id) byId.delete(this.id);
        if (this.parent) {
          this.parent.children = this.parent.children.filter(c => c !== this);
          this.parent = null;
        }
      },
    };
    return el;
  };

  const body = makeEl('body');
  const findAllText = (el: FakeEl): string[] => {
    const out: string[] = [];
    if (el.textContent) out.push(el.textContent);
    for (const c of el.children) out.push(...findAllText(c));
    return out;
  };
  const findByAttr = (el: FakeEl, attr: string, val: string): FakeEl | null => {
    if (el.attributes[attr] === val) return el;
    for (const c of el.children) {
      const hit = findByAttr(c, attr, val);
      if (hit) return hit;
    }
    return null;
  };

  const fakeDoc = {
    body,
    createElement: (tag: string) => makeEl(tag),
    getElementById: (id: string) => byId.get(id) ?? null,
  };

  return { fakeDoc, body, findAllText, findByAttr };
}

describe('campaign/sump/chain', () => {
  beforeEach(() => {
    vi.stubGlobal('sessionStorage', createMemoryStorage());
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    clearSumpChain();
    clearSeraphimSeeded();
    vi.unstubAllGlobals();
  });

  it('starts a fresh Sump chain at Part 1 (sump_rim) with 8 Bailiffs and persists under SUMP_CHAIN_KEY', () => {
    const state = startSumpChain({
      weaponIds: ['rifle', 'shotgun'],
      activeWeaponIndex: 0,
      ammoByWeapon: { rifle: 180, shotgun: 32 },
      health: 100,
      armor: 100,
    });

    expect(state.active).toBe(true);
    expect(state.partIndex).toBe(0);
    expect(state.currentMap).toBe(SUMP_MAPS.rim);
    expect(state.currentContract).toBe(SUMP_CONTRACTS.rim);
    expect(state.kills).toBe(0);
    expect(state.limbsSevered).toBe(0);
    expect(state.bailiffsAlive).toBe(SUMP_INITIAL_BAILIFFS);
    expect(state.seraphimSeeded).toBe(false);
    expect(state.uncompliant).toBe(false);

    const raw = sessionStorage.getItem(SUMP_CHAIN_KEY);
    expect(raw).not.toBeNull();
    const loaded = loadSumpChain();
    expect(loaded).toEqual(state);
  });

  it('validates and rejects corrupt or missing sessionStorage payloads', () => {
    expect(loadSumpChain()).toBeNull();

    sessionStorage.setItem(SUMP_CHAIN_KEY, '{not-json');
    expect(loadSumpChain()).toBeNull();

    sessionStorage.setItem(SUMP_CHAIN_KEY, JSON.stringify({ active: true, partIndex: 99 }));
    expect(loadSumpChain()).toBeNull();

    // Unknown map id rejected
    const good = startSumpChain();
    sessionStorage.setItem(SUMP_CHAIN_KEY, JSON.stringify({ ...good, currentMap: 'invalid_map' }));
    expect(loadSumpChain()).toBeNull();

    // Negative ammo rejected
    sessionStorage.setItem(SUMP_CHAIN_KEY, JSON.stringify({ ...good, ammoByWeapon: { rifle: -5 } }));
    expect(loadSumpChain()).toBeNull();
  });

  it('strictly keeps uncompliant = false even if storage or callers attempt to tamper with it', () => {
    const base = startSumpChain();
    const tampered = { ...base, uncompliant: true };
    sessionStorage.setItem(SUMP_CHAIN_KEY, JSON.stringify(tampered));

    const loaded = loadSumpChain();
    expect(loaded).not.toBeNull();
    expect(loaded!.uncompliant).toBe(false);

    saveSumpChain(tampered as unknown as SumpChainState);
    const reloaded = loadSumpChain();
    expect(reloaded!.uncompliant).toBe(false);
  });

  it('accumulates kills and limbsSevered across all 4 parts and tracks 8 -> 6 -> 5 -> 3 -> 0 Bailiff thinning', () => {
    startSumpChain({
      weaponIds: ['rifle', 'shotgun'],
      activeWeaponIndex: 0,
      ammoByWeapon: { rifle: 150, shotgun: 24 },
      health: 100,
      armor: 100,
    });

    // Part 1: sump_rim combat
    recordSumpKill(18);
    recordSumpKill(12);
    recordSumpKill(-5); // ignored
    recordSumpKill(Number.NaN); // ignored
    recordSumpLimbSever(9);
    recordSumpLimbSever(4);
    expect(loadSumpChain()?.kills).toBe(30);
    expect(loadSumpChain()?.limbsSevered).toBe(13);

    // Handoff 1 -> 2 (`sump.handoffToWorks`): all 8 Bailiffs enter Works with Buzzsaw + Rocket
    const part2 = advanceSumpPart(SUMP_CALLS.handoffToWorks, {
      weaponIds: ['rifle', 'shotgun', 'buzzsaw', 'rocket'],
      activeWeaponIndex: 2,
      ammoByWeapon: { rifle: 120, shotgun: 18, buzzsaw: 240, rocket: 4 },
      health: 86,
      armor: 60,
      creditsDelta: 1200,
      bailiffsAlive: 8,
    });
    expect(part2.partIndex).toBe(1);
    expect(part2.currentMap).toBe(SUMP_MAPS.works);
    expect(part2.currentContract).toBe(SUMP_CONTRACTS.works);
    expect(part2.kills).toBe(30);
    expect(part2.limbsSevered).toBe(13);
    expect(part2.bailiffsAlive).toBe(8);
    expect(part2.weaponIds).toEqual(['rifle', 'shotgun', 'buzzsaw', 'rocket']);
    expect(part2.activeWeaponIndex).toBe(2);
    expect(part2.creditsEarned).toBe(1200);

    // Part 2: Misprint (8 -> 6), Vat Gallery reads live kills/limbs, Drop Shaft (6 -> 5)
    recordSumpKill(26);
    recordSumpLimbSever(11);
    setSumpBailiffsAlive(6);
    expect(loadSumpChain()?.bailiffsAlive).toBe(6);
    expect(loadSumpChain()?.kills).toBe(56);
    expect(loadSumpChain()?.limbsSevered).toBe(24);
    setSumpBailiffsAlive(5);

    // Handoff 2 -> 3 (`sump.handoffToDeep`)
    const part3 = advanceSumpPart(SUMP_CALLS.handoffToDeep, {
      weaponIds: ['rifle', 'shotgun', 'buzzsaw', 'rocket', 'stakegun'],
      activeWeaponIndex: 4,
      ammoByWeapon: { rifle: 90, shotgun: 12, buzzsaw: 160, rocket: 2, stakegun: 18 },
      health: 74,
      armor: 45,
      creditsDelta: 950,
    });
    expect(part3.partIndex).toBe(2);
    expect(part3.currentMap).toBe(SUMP_MAPS.deep);
    expect(part3.currentContract).toBe(SUMP_CONTRACTS.deep);
    expect(part3.bailiffsAlive).toBe(5);
    expect(part3.kills).toBe(56);
    expect(part3.limbsSevered).toBe(24);
    expect(part3.creditsEarned).toBe(2150);

    // Part 3: Flare Line (5 -> 3), Tallow Blackout (3 -> 0)
    setSumpBailiffsAlive(3);
    expect(loadSumpChain()?.bailiffsAlive).toBe(3);
    setSumpBailiffsAlive(0);
    expect(loadSumpChain()?.bailiffsAlive).toBe(0);
    // Clamping out-of-range bailiff counts
    expect(setSumpBailiffsAlive(-3).bailiffsAlive).toBe(0);
    expect(setSumpBailiffsAlive(99).bailiffsAlive).toBe(SUMP_INITIAL_BAILIFFS);
    setSumpBailiffsAlive(0);

    // Handoff 3 -> 4 (`sump.handoffToKettle`)
    const part4 = advanceSumpPart(SUMP_CALLS.handoffToKettle, {
      killsDelta: 48,
      limbsSeveredDelta: 20,
      weaponIds: ['rifle', 'kiln', 'autocannon', 'lance'],
      activeWeaponIndex: 1,
      ammoByWeapon: { rifle: 60, kiln: 180, autocannon: 80, lance: 12 },
      health: 68,
      armor: 30,
      creditsDelta: 1500,
    });
    expect(part4.partIndex).toBe(3);
    expect(part4.currentMap).toBe(SUMP_MAPS.kettle);
    expect(part4.currentContract).toBe(SUMP_CONTRACTS.kettle);
    expect(part4.kills).toBe(104);
    expect(part4.limbsSevered).toBe(44);
    expect(part4.bailiffsAlive).toBe(0);
    expect(part4.creditsEarned).toBe(3650);
    expect(part4.uncompliant).toBe(false);

    // Section 19 completion: Seraphim seeded, Council still regains control (`uncompliant: false`)
    const seeded = markSeraphimSeeded();
    expect(seeded.seraphimSeeded).toBe(true);
    expect(seeded.uncompliant).toBe(false);
    expect(isSeraphimSeeded()).toBe(true);
    expect(localStorage.getItem(SUMP_SERAPHIM_SEEDED_KEY)).toBe('1');

    // Section 20 completion clears session chain while preserving persistent `seraphimSeeded`
    const finished = completeSumpMission();
    expect(finished.active).toBe(false);
    expect(finished.seraphimSeeded).toBe(true);
    expect(finished.uncompliant).toBe(false);
    expect(loadSumpChain()).toBeNull();
    expect(isSeraphimSeeded()).toBe(true);
  });

  it('resolves all target forms (partIndex, handoff call, contract ID, map ID)', () => {
    expect(resolveSumpPartIndex(0)).toBe(0);
    expect(resolveSumpPartIndex(SUMP_CONTRACTS.rim)).toBe(0);
    expect(resolveSumpPartIndex(SUMP_MAPS.rim)).toBe(0);

    expect(resolveSumpPartIndex(1)).toBe(1);
    expect(resolveSumpPartIndex(SUMP_CALLS.handoffToWorks)).toBe(1);
    expect(resolveSumpPartIndex(SUMP_CONTRACTS.works)).toBe(1);
    expect(resolveSumpPartIndex(SUMP_MAPS.works)).toBe(1);

    expect(resolveSumpPartIndex(2)).toBe(2);
    expect(resolveSumpPartIndex(SUMP_CALLS.handoffToDeep)).toBe(2);
    expect(resolveSumpPartIndex(SUMP_CONTRACTS.deep)).toBe(2);
    expect(resolveSumpPartIndex(SUMP_MAPS.deep)).toBe(2);

    expect(resolveSumpPartIndex(3)).toBe(3);
    expect(resolveSumpPartIndex(SUMP_CALLS.handoffToKettle)).toBe(3);
    expect(resolveSumpPartIndex(SUMP_CONTRACTS.kettle)).toBe(3);
    expect(resolveSumpPartIndex(SUMP_MAPS.kettle)).toBe(3);

    expect(SUMP_PARTS).toHaveLength(4);
    expect(Object.keys(SUMP_HANDOFF_CURTAINS)).toEqual(['1', '2', '3']);
  });

  it('maps live kill/limb counts to monotonic TTS voice-band buckets in getVatStatsBand', () => {
    expect(VAT_STATS_BANDS.length).toBeGreaterThanOrEqual(5);

    expect(getVatStatsBand(0)).toMatchObject({ id: 'none', hudCount: 0 });
    expect(getVatStatsBand(-10)).toMatchObject({ id: 'none', hudCount: 0 });
    expect(getVatStatsBand(Number.NaN)).toMatchObject({ id: 'none', hudCount: 0 });

    expect(getVatStatsBand(1)).toMatchObject({ id: 'handful', hudCount: 1 });
    expect(getVatStatsBand(14.9)).toMatchObject({ id: 'handful', hudCount: 14 });

    expect(getVatStatsBand(15)).toMatchObject({ id: 'dozens', hudCount: 15 });
    expect(getVatStatsBand(49)).toMatchObject({ id: 'dozens', hudCount: 49 });

    expect(getVatStatsBand(50)).toMatchObject({ id: 'fifty_plus', hudCount: 50 });
    expect(getVatStatsBand(99)).toMatchObject({ id: 'fifty_plus', hudCount: 99 });

    expect(getVatStatsBand(100)).toMatchObject({ id: 'hundred_plus', hudCount: 100 });
    expect(getVatStatsBand(199)).toMatchObject({ id: 'hundred_plus', hudCount: 199 });

    expect(getVatStatsBand(200)).toMatchObject({ id: 'two_hundred_plus', hudCount: 200 });
    expect(getVatStatsBand(640)).toMatchObject({ id: 'two_hundred_plus', hudCount: 640 });
    expect(getVatStatsBand(Infinity)).toMatchObject({ id: 'two_hundred_plus', hudCount: 200 });

    for (const sample of [0, 7, 32, 74, 140, 310]) {
      const band = getVatStatsBand(sample);
      expect(band.spokenKills.length).toBeGreaterThan(0);
      expect(band.spokenLimbs.length).toBeGreaterThan(0);
    }
  });

  it('builds Sump navigation search queries preserving dev/unlock flags and stripping stale map/custom keys', () => {
    const q = buildSumpSearch(SUMP_CONTRACTS.works, '?dev=1&unlock=1&map=sump_rim&custom=1&autostart=1&mission=sump_rim&beat=lip_juggernaut');
    const params = new URLSearchParams(q);
    expect(params.get('contract')).toBe(SUMP_CONTRACTS.works);
    expect(params.get('deploy')).toBe('1');
    expect(params.get('dev')).toBe('1');
    expect(params.get('unlock')).toBe('1');
    expect(params.has('map')).toBe(false);
    expect(params.has('custom')).toBe(false);
    expect(params.has('beat')).toBe(false);
    expect(params.has('mission')).toBe(false);
    expect(params.has('autostart')).toBe(false);
  });

  it('handles diegetic curtain safely when document is undefined and renders/removes cleanly when DOM exists', () => {
    // Headless Node check (no document)
    vi.stubGlobal('document', undefined);
    expect(showSumpCurtain('TITLE', 'SUB', 'SUBLEVEL 01')).toBeNull();
    expect(() => hideSumpCurtain()).not.toThrow();

    // Mock DOM check
    const { fakeDoc, body, findAllText, findByAttr } = createFakeDom();
    vi.stubGlobal('document', fakeDoc);
    vi.stubGlobal('requestAnimationFrame', undefined);

    startSumpChain({ kills: 42, limbsSevered: 19, bailiffsAlive: 6 });

    const el = showSumpCurtain(
      'BLAST GATE SEALED',
      '14TH RECOVERIES DESCENDING',
      'SUB-LEVEL 01 // RENDERING WORKS',
    );
    expect(el).not.toBeNull();
    expect(el!.id).toBe(SUMP_CURTAIN_ID);
    expect(body.children).toHaveLength(1);
    expect(findByAttr(el as unknown as FakeEl, 'data-sump-curtain', 'title')?.textContent).toBe('BLAST GATE SEALED');
    expect(findByAttr(el as unknown as FakeEl, 'data-sump-curtain', 'subtitle')?.textContent).toBe('14TH RECOVERIES DESCENDING');
    expect(findByAttr(el as unknown as FakeEl, 'data-sump-curtain', 'sublevel')?.textContent).toBe('SUB-LEVEL 01 // RENDERING WORKS');

    const allText = findAllText(el as unknown as FakeEl).join(' ');
    expect(allText).toContain(SUMP_FORM_REF);
    expect(allText).toContain('6 / 8 BAILIFFS');
    expect(allText).toContain('42 KIA');
    expect(allText).toContain('19 LIMBS');

    // Calling again replaces previous curtain cleanly (no duplicate nodes)
    showSumpCurtain('FREIGHT LIFT', 'DESCENDING', 'SUB-LEVEL 03');
    expect(body.children).toHaveLength(1);

    hideSumpCurtain();
    expect(body.children).toHaveLength(0);
    expect(fakeDoc.getElementById(SUMP_CURTAIN_ID)).toBeNull();
  });

  it('runs transitionToSumpPart safely in headless Node without location and degrades safely without sessionStorage', async () => {
    vi.stubGlobal('location', undefined);
    startSumpChain({ kills: 15, bailiffsAlive: 8 });

    const search = await transitionToSumpPart(SUMP_CALLS.handoffToWorks, {
      killsDelta: 10,
      health: 92,
    });
    expect(search).toContain(`contract=${SUMP_CONTRACTS.works}`);
    expect(loadSumpChain()?.partIndex).toBe(1);
    expect(loadSumpChain()?.kills).toBe(25);
    expect(loadSumpChain()?.health).toBe(92);

    // No sessionStorage / localStorage available
    vi.stubGlobal('sessionStorage', undefined);
    vi.stubGlobal('localStorage', undefined);
    expect(loadSumpChain()).toBeNull();
    expect(() => saveSumpChain(startSumpChain())).not.toThrow();
    expect(() => clearSumpChain()).not.toThrow();
    expect(isSeraphimSeeded()).toBe(false);
  });
});
